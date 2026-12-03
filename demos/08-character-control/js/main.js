// main.js — demo 08: control a character, A/B between a code-built fox and a rigged model, same clips and cloth.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Character } from './character.js';
import { propFrame, boneVertexCenter } from './rig.js';
import { buildWorld } from './world.js';
import { Sfx } from './audio.js';
import { ACTIONS } from './clips.js';
import { applyClay } from './lighting-rig.js';

const Q = new URLSearchParams(location.search);
const P = {
  hud: Q.get('hud') === '1', check: Q.get('check') === '1', manual: Q.get('manual') === '1', clay: Q.get('clay') === '1',
  char: Q.get('char') || 'both', demo: Q.get('demo') || null, view: Q.get('view') || null, slow: parseFloat(Q.get('slow') || '1'),
  q: Q.get('q') || 'auto', t: parseFloat(Q.get('t') || '0'), model: Q.get('model') || 'assets/fox/fox.glb', ui: Q.get('ui') !== '0',
};
const errors = [];
const logErr = (where, e) => { errors.push(`${where}: ${e && e.message || e}`); if (errors.length > 50) errors.shift(); console.error(where, e); };

// ------------------------------------------------------------------------------------------------ renderer, scene
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const quality = P.q === 'auto' ? (window.devicePixelRatio > 1.5 ? 'med' : 'high') : P.q;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality === 'low' ? 1 : quality === 'med' ? 1.25 : 1.5));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);
const world = buildWorld(THREE, scene, renderer, { quality });
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

// ------------------------------------------------------------------------------------------------ characters
const sfx = new Sfx();
const chars = {};               // code, model
const SCARF = (colors) => ({
  colors, radius: 0.088, tube: 0.034, neckY: 1.19, neckZ: -0.045, tilt: 0.22,
  tails: [
    { len: 0.86, width: 0.13, anchor: [0.055, 1.19, -0.105], across: [0.6, 0, 0.8], cols: 4, rows: 18 },
    { len: 0.62, width: 0.12, anchor: [0.085, 1.2, -0.05], across: [0.3, 0, 1], cols: 4, rows: 14 },
  ],
});
// Both characters come through the same path: a rigged GLB (built by tools/build-codefox.sh or tools/build-model.sh)
// plus skeleton.json (bone heads/tails: glTF has no bone tails, spring chains and colliders need them).
const sanitize = n => n.replace(/\s/g, '_').replace(/[\[\]\.:\/]/g, '');
async function addRigged(key, url, skelUrl, scarfColors) {
  const [gltf, skel] = await Promise.all([new GLTFLoader().loadAsync(url), fetch(skelUrl).then(r => { if (!r.ok) throw new Error(skelUrl + ' ' + r.status); return r.json(); })]);
  const g = gltf.scene; let tris = 0;
  const all = {}; g.traverse(o => { if (o.isBone) all[o.name] = o; if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; tris += o.geometry.index ? o.geometry.index.count / 3 : o.geometry.attributes.position.count / 3; } });
  const bones = {}, tails = {};
  for (const [n, j] of Object.entries(skel.joints)) if (all[sanitize(n)]) { bones[n] = all[sanitize(n)]; tails[n] = j.t; }
  let wrench = null; g.traverse(o => { if (!wrench && /wrench/i.test(o.name) && !o.isBone) wrench = o; });
  const wrap = new THREE.Group(); wrap.add(g); wrap.updateMatrixWorld(true);
  // The prop stays where the author put it (placed at build time from the author's pose); only its frame is measured.
  // The fingers close around it through the grip pose in the clips (GRIP_R). regripProp is for props without a placement.
  let gripOriginLocal = null, gripAxisLocal = null, propLength = 0.4;
  if (wrench && bones['prop.R']) {
    const fist = boneVertexCenter(THREE, wrap, sanitize('rightHand'));
    const f = propFrame(THREE, wrench, bones['prop.R'], fist);
    gripOriginLocal = f.origin; gripAxisLocal = f.axis; propLength = f.length * 0.85;
    (window.__propFrame = window.__propFrame || {})[key] = { axisWorld: f.axisWorld.toArray(), length: f.length, gripDistance: f.gripDistance };
  }
  chars[key] = new Character(THREE, scene, { group: wrap, bones, tails, wrench, gripAxisLocal, gripOriginLocal },
    { name: key, scarf: SCARF(scarfColors), propLength });
  chars[key].triangles = tris;
  if (P.clay) applyClay(THREE, wrap);
}

// ------------------------------------------------------------------------------------------------ controller (shared input)
const ctl = { pos: new THREE.Vector3(0, 0, 0), yaw: 0, speed: 0, vel: new THREE.Vector3(), vy: 0, grounded: true, sitting: false, wantRun: false };
const keys = new Set();
const pending = [];               // queued actions
const camState = { yaw: -0.55, pitch: 0.2, dist: 4.2, target: new THREE.Vector3(0, 1, 0) };
let mode = ['code', 'model', 'both'].includes(P.char) ? P.char : 'both';
let timeScale = P.slow, windOn = true, showSkel = false, showCols = false, runToggle = false;
const helpers = [];

function active() { return mode === 'both' ? ['code', 'model'].filter(k => chars[k]) : [chars[mode] ? mode : 'code']; }
function offsets() { return mode === 'both' && chars.model ? { code: -0.55, model: 0.55 } : { code: 0, model: 0 }; }
function primary() { return chars[active()[0]]; }

function trigger(name) {
  sfx.unlock();
  if (name === 'sit') { ctl.sitting = !ctl.sitting; for (const k of active()) sfx.play(ctl.sitting ? 'sitDown' : 'standUp', { pan: panOf(k) }); return; }
  if (ctl.sitting) { ctl.sitting = false; return; }
  if (name === 'jump') { if (!ctl.grounded || primary().anim.busy()) return; for (const k of active()) chars[k].anim.play('jumpStart'); return; }
  if (!ctl.grounded) return;
  if (primary().anim.busy() && name !== 'hurt') return;
  for (const k of active()) chars[k].anim.play(name);
}

function updateController(dt, input) {
  const busy = active().some(k => chars[k].anim.busy());
  let mx = input.x, mz = input.z;
  if (ctl.sitting && (mx || mz)) ctl.sitting = false;
  if (busy || ctl.sitting) { mx = 0; mz = 0; }
  const len = Math.hypot(mx, mz);
  const target = len > 0.01 ? (input.run ? 5.0 : 1.6) : 0;
  // move relative to the camera: forward = away from the camera
  if (len > 0.01) {
    // camera at angle cy around the target: forward = away from the camera, right = camera's right.
    // Scripted demos move in world space (as if the camera sat at -Z looking +Z), independent of the camera.
    const cy = input.world ? Math.PI : camState.yaw;
    const fx = -Math.sin(cy), fz = -Math.cos(cy), rx = Math.cos(cy), rz = -Math.sin(cy);
    const wx = (mx * rx + mz * fx) / len, wz = (mx * rz + mz * fz) / len;
    const want = Math.atan2(wx, wz);
    let dy = ((want - ctl.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    const yawBefore = ctl.yaw;
    ctl.yaw += Math.max(-1, Math.min(1, dy / 0.12)) * Math.min(Math.abs(dy), 14 * dt);
    ctl.yawRate = (ctl.yaw - yawBefore) / Math.max(dt, 1e-4);
  }
  if (len <= 0.01) ctl.yawRate = 0;
  const speedBefore = ctl.speed;
  const acc = target > ctl.speed ? 9 : 12;
  ctl.speed += Math.max(-acc * dt, Math.min(acc * dt, target - ctl.speed));
  if (!ctl.grounded) ctl.speed = Math.max(ctl.speed, 0);
  ctl.accel = (ctl.speed - speedBefore) / Math.max(dt, 1e-4);
  if (speedBefore < 3 && ctl.speed >= 3 && ctl.grounded) dust(ctl.pos, 6, 0.6);
  const fx = Math.sin(ctl.yaw), fz = Math.cos(ctl.yaw);
  // Constant speed; planted feet are held by foot-locking IK (character.js), cycles are stride-matched.
  ctl.pos.x += fx * ctl.speed * dt; ctl.pos.z += fz * ctl.speed * dt;
  // vertical
  if (!ctl.grounded) {
    // game jump: floaty near the apex, falls faster than it rises
    const g = 9.8 * (Math.abs(ctl.vy) < 1.0 ? 0.6 : ctl.vy < 0 ? 1.7 : 1.0);
    ctl.vy -= g * dt; ctl.pos.y += ctl.vy * dt;
    if (ctl.pos.y <= 0) {
      const impact = -ctl.vy; ctl.pos.y = 0; ctl.vy = 0; ctl.grounded = true;
      for (const k of active()) { chars[k].anim.play('land'); sfx.play('land', { impact, pan: panOf(k) }); }
      dust(ctl.pos, 14, 1); addShake(Math.min(0.35, impact * 0.05));
    }
  }
  // collisions: circles + boundary
  const R = mode === 'both' ? 0.85 : 0.35;
  for (const c of world.colliders) {
    const dx = ctl.pos.x - c.x, dz = ctl.pos.z - c.z, d = Math.hypot(dx, dz), m = c.r + R;
    if (d < m && d > 1e-4) { ctl.pos.x = c.x + dx / d * m; ctl.pos.z = c.z + dz / d * m; }
  }
  const rr = Math.hypot(ctl.pos.x, ctl.pos.z); if (rr > 11.5) { ctl.pos.x *= 11.5 / rr; ctl.pos.z *= 11.5 / rr; }
}

function panOf(k) {
  const c = chars[k]; if (!c) return 0;
  const p = c.root.position.clone().project(camera); return Math.max(-0.8, Math.min(0.8, p.x * 0.8));
}

// ------------------------------------------------------------------------------------------------ cast VFX (sparks)
const sparks = [];
const sparkGeo = new THREE.BufferGeometry(); const SPN = 240;
sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPN * 3), 3));
sparkGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SPN * 3), 3));
const sparkPts = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ size: 0.05, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true }));
sparkPts.frustumCulled = false; scene.add(sparkPts);
let sparkRng = 1;
const rnd = () => { sparkRng = (sparkRng * 16807) % 2147483647; return sparkRng / 2147483647; };
function burst(at, n = 90, power = 1) {
  for (let i = 0; i < n; i++) {
    const th = rnd() * Math.PI * 2, ph = Math.acos(2 * rnd() - 1), s = (0.8 + rnd() * 2.2) * power;
    sparks.push({ p: at.clone(), v: new THREE.Vector3(Math.sin(ph) * Math.cos(th), Math.cos(ph) * 0.8 + 0.6, Math.sin(ph) * Math.sin(th)).multiplyScalar(s), life: 0.7 + rnd() * 0.7, age: 0 });
  }
  while (sparks.length > SPN) sparks.shift();
}
function updateSparks(dt) {
  const pa = sparkGeo.attributes.position.array, ca = sparkGeo.attributes.color.array;
  for (let i = sparks.length - 1; i >= 0; i--) { const s = sparks[i]; s.age += dt; if (s.age > s.life) { sparks.splice(i, 1); continue; } s.v.y -= 1.5 * dt; s.v.multiplyScalar(1 - 1.8 * dt); s.p.addScaledVector(s.v, dt); }
  for (let i = 0; i < SPN; i++) {
    const s = sparks[i];
    if (!s) { pa[i * 3 + 1] = -100; continue; }
    pa.set([s.p.x, s.p.y, s.p.z], i * 3); const k = 1 - s.age / s.life; ca.set([1.6 * k, 1.3 * k, 0.6 * k + 0.4 * k * k], i * 3);
  }
  sparkGeo.attributes.position.needsUpdate = true; sparkGeo.attributes.color.needsUpdate = true;
}

// ------------------------------------------------------------------------------------------------ dust puffs (soft sprites, per-point alpha)
const DN = 160, dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DN * 3), 3));
dustGeo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(DN), 1));
dustGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(DN), 1));
const dustMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { color: { value: new THREE.Color(0.78, 0.72, 0.62) }, scale: { value: 1 } },
  vertexShader: `attribute float aAlpha; attribute float aSize; varying float vA; uniform float scale;
    void main(){ vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position,1.); gl_PointSize = aSize * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform vec3 color; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5) * 2.; float a = vA * smoothstep(1., 0.2, d); if (a < 0.01) discard; gl_FragColor = vec4(color, a * 0.55);
    #include <colorspace_fragment>
  }`,
});
const dustPts = new THREE.Points(dustGeo, dustMat); dustPts.frustumCulled = false; scene.add(dustPts);
const dusts = [];
function dust(at, n = 10, power = 1) {
  for (let i = 0; i < n; i++) { const a = rnd() * Math.PI * 2, s = (0.4 + rnd() * 0.9) * power;
    dusts.push({ p: new THREE.Vector3(at.x + Math.cos(a) * 0.12, 0.04, at.z + Math.sin(a) * 0.12), v: new THREE.Vector3(Math.cos(a) * s, 0.25 + rnd() * 0.4, Math.sin(a) * s), age: 0, life: 0.5 + rnd() * 0.4, size: 0.18 + rnd() * 0.16 }); }
  while (dusts.length > DN) dusts.shift();
}
function updateDust(dt) {
  dustMat.uniforms.scale.value = renderer.domElement.height * 0.9;
  const pa = dustGeo.attributes.position.array, aa = dustGeo.attributes.aAlpha.array, sa = dustGeo.attributes.aSize.array;
  for (let i = dusts.length - 1; i >= 0; i--) { const d = dusts[i]; d.age += dt; if (d.age > d.life) { dusts.splice(i, 1); continue; } d.v.multiplyScalar(1 - 3.5 * dt); d.p.addScaledVector(d.v, dt); }
  for (let i = 0; i < DN; i++) { const d = dusts[i]; if (!d) { aa[i] = 0; continue; } const k = d.age / d.life;
    pa.set([d.p.x, d.p.y, d.p.z], i * 3); aa[i] = (1 - k) * Math.min(1, d.age * 12); sa[i] = d.size * (1 + k * 1.8); }
  for (const a of ['position', 'aAlpha', 'aSize']) dustGeo.attributes[a].needsUpdate = true;
}

// ------------------------------------------------------------------------------------------------ swing trail (ribbon from wrench grip to tip)
const TRN = 14;
function makeTrail() {
  const g = new THREE.BufferGeometry(); const pos = new Float32Array(TRN * 2 * 3), al = new Float32Array(TRN * 2), idx = [];
  for (let i = 0; i < TRN - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aAlpha', new THREE.BufferAttribute(al, 1)); g.setIndex(idx);
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'attribute float aAlpha; varying float vA; void main(){ vA = aAlpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(vec3(0.75,0.88,1.0) * vA, vA); }' });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; scene.add(mesh);
  return { mesh, hist: [], fade: 0 };
}
const trails = {};
function updateTrails(dt) {
  for (const k of ['code', 'model']) {
    const c = chars[k]; if (!c) continue; const T = trails[k] || (trails[k] = makeTrail());
    T.mesh.visible = active().includes(k);
    const on = c.anim.trail;
    T.fade = on ? 1 : Math.max(0, T.fade - dt * 6);
    if (on || T.fade > 0) {
      const base = c.wrench.localToWorld(c.grip2Local.clone()), tip = c.wrenchTip();
      if (on) { T.hist.unshift([base, tip]); if (T.hist.length > TRN) T.hist.pop(); }
    } else T.hist.length = 0;
    const pos = T.mesh.geometry.attributes.position.array, al = T.mesh.geometry.attributes.aAlpha.array;
    for (let i = 0; i < TRN; i++) {
      const h = T.hist[Math.min(i, T.hist.length - 1)];
      if (!h) { al[i * 2] = al[i * 2 + 1] = 0; continue; }
      pos.set(h[0].toArray(), i * 6); pos.set(h[1].toArray(), i * 6 + 3);
      const a = (1 - i / TRN) * T.fade * (i < T.hist.length ? 1 : 0); al[i * 2] = a * 0.15; al[i * 2 + 1] = a * 0.85;
    }
    T.mesh.geometry.attributes.position.needsUpdate = true; T.mesh.geometry.attributes.aAlpha.needsUpdate = true;
  }
}

// ------------------------------------------------------------------------------------------------ events -> sound, VFX, physics
const eventLog = [];
function handleEvents(k, evs) {
  const c = chars[k], pan = panOf(k), isPrimary = c === primary();
  for (const e of evs) {
    eventLog.push({ t: simTime, char: k, name: e.name }); if (eventLog.length > 400) eventLog.shift();
    switch (e.name) {
      case 'footL': case 'footR': {
        const p = c.rig.worldPos(e.name === 'footL' ? 'leftToes' : 'rightToes');
        sfx.play(e.name, { gait: e.gait, surface: Math.hypot(p.x, p.z) > 6 ? 'grass' : 'stone', pan, gain: mode === 'both' ? 0.7 : 1 });
        if (e.gait === 'run') dust(p, 3, 0.5);
        break;
      }
      case 'launch': if (isPrimary && ctl.grounded) { ctl.vy = 5.2; ctl.grounded = false; ctl.pos.y = 0.001; } sfx.play('launch', { pan }); break;
      case 'swing': sfx.play('swing', { pan }); break;
      case 'impact': {
        const tip = c.wrenchTip(), dp = new THREE.Vector3(tip.x - world.dummy.position.x, 0, tip.z - world.dummy.position.z);
        if (dp.length() < 0.9) {
          world.hitDummy(Math.sin(ctl.yaw), Math.cos(ctl.yaw), 1.4); sfx.play('impact', { pan });
          if (isPrimary) { hitStop = 0.085; addShake(0.5); burst(tip, 26, 0.6); }
        }
        break;
      }
      case 'shake': if (isPrimary) addShake(e.data || 0.3); break;
      case 'flash': c.flash(e.data || 0.15); if (isPrimary) hitStop = Math.max(hitStop, 0.06); break;
      case 'cast': burst(c.wrenchTip(), 120, 1.4); sfx.play('cast', { pan }); break;
      default: sfx.play(e.name, { pan });
    }
  }
}

// ------------------------------------------------------------------------------------------------ demo scripts (deterministic, for ?manual=1 and showcase)
// each: (t) => {x, z, run, actions: [[time, name]]}; x/z in camera space (z = forward)
const DEMOS = {
  idle: () => ({ x: 0, z: 0 }),
  walk: t => ({ x: 0, z: t > 0.3 ? 1 : 0 }),
  run: t => ({ x: 0, z: t > 0.3 ? 1 : 0, run: true }),
  turn: t => ({ x: t > 0.3 ? Math.sin(t * 0.9) : 0, z: t > 0.3 ? 1 : 0, run: t > 3 }),
  jump: () => ({ x: 0, z: 0, actions: [[0.5, 'jump']] }),
  runjump: t => ({ x: 0, z: t > 0.2 ? 1 : 0, run: true, actions: [[1.4, 'jump']] }),
  cast: () => ({ x: 0, z: 0, actions: [[0.4, 'cast']] }),
  strike: () => ({ x: 0, z: 0, actions: [[0.4, 'strike']], start: { x: 1.6 - 0.62 * Math.sin(0.0), z: 3.2 - 0.9, yaw: 0 } }),
  hurt: () => ({ x: 0, z: 0, actions: [[0.4, 'hurt']] }),
  wave: () => ({ x: 0, z: 0, actions: [[0.4, 'wave']] }),
  walkwave: t => ({ x: 0, z: t > 0.2 ? 1 : 0, actions: [[0.8, 'wave']] }),
  bow: () => ({ x: 0, z: 0, actions: [[0.4, 'bow']] }),
  sit: () => ({ x: 0, z: 0, actions: [[0.4, 'sit']] }),
};
let demoFired = new Set();
function demoInput(t) {
  const d = DEMOS[P.demo]; if (!d) return null;
  const s = d(t);
  for (const [at, name] of s.actions || []) if (t >= at && !demoFired.has(at + name)) { demoFired.add(at + name); trigger(name); }
  return { x: s.x || 0, z: s.z || 0, run: !!s.run, world: true };
}

// ------------------------------------------------------------------------------------------------ camera
function updateCamera(dt, snap) {
  const tgt = ctl.pos.clone().add(new THREE.Vector3(0, ctl.sitting ? 0.6 : 1.0, 0));
  camState.target.lerp(tgt, snap ? 1 : Math.min(1, dt * 6));
  const { yaw, pitch, dist } = camState;
  camera.position.set(camState.target.x + Math.sin(yaw) * Math.cos(pitch) * dist, camState.target.y + Math.sin(pitch) * dist, camState.target.z + Math.cos(yaw) * Math.cos(pitch) * dist);
  // camera collision: pull in when an obstacle (wall block, crate, dummy) stands between target and camera
  const t0 = camState.target, cp = camera.position;
  for (const c of world.colliders) {
    const dx = cp.x - t0.x, dz = cp.z - t0.z, L2 = dx * dx + dz * dz; if (L2 < 1e-6) continue;
    const u = Math.max(0, Math.min(1, ((c.x - t0.x) * dx + (c.z - t0.z) * dz) / L2));
    const px = t0.x + dx * u, pz = t0.z + dz * u, dd = Math.hypot(px - c.x, pz - c.z);
    const yAt = t0.y + (cp.y - t0.y) * u;
    if (dd < c.r + 0.25 && yAt < (c.h || 1.8) && u > 0.05) { const k = Math.max(0.25, u - 0.12); cp.set(t0.x + dx * k, t0.y + (cp.y - t0.y) * k, t0.z + dz * k); }
  }
  if (camera.position.y < 0.15) camera.position.y = 0.15;
  camera.lookAt(camState.target);
  // camera shake from trauma^2 (smooth noise, deterministic in sim time)
  const sh = trauma * trauma;
  if (sh > 1e-4) {
    const n = (f, o) => Math.sin(simTime * f + o) * 0.6 + Math.sin(simTime * f * 2.3 + o * 1.7) * 0.4;
    camera.position.add(new THREE.Vector3(n(37, 1), n(41, 2), n(33, 3)).multiplyScalar(0.05 * sh));
    camera.rotateZ(n(29, 4) * 0.03 * sh);
  }
}
const VIEWS = {
  front: { yaw: 0, pitch: 0.12, dist: 3.4 }, back: { yaw: Math.PI, pitch: 0.2, dist: 3.4 }, side: { yaw: Math.PI / 2, pitch: 0.1, dist: 3.4 },
  q34: { yaw: 0.75, pitch: 0.18, dist: 3.6 }, close: { yaw: 0.4, pitch: 0.06, dist: 1.8 }, high: { yaw: 0.6, pitch: 0.8, dist: 6 },
};
function setView(name) { const v = VIEWS[name]; if (!v) return false; Object.assign(camState, { ...v, yaw: v.yaw + ctl.yaw }); updateCamera(0, true); return true; }

// ------------------------------------------------------------------------------------------------ simulation step
let simTime = 0;
const wind = [0, 0, 0];
let hitStop = 0, trauma = 0;
function addShake(a) { trauma = Math.min(1, trauma + a); }
function step(dtIn) {
  // hit-stop: the world almost freezes for a few frames when a blow lands (attacker, target, cloth, effects)
  const dt = hitStop > 0 ? dtIn * 0.04 : dtIn;
  hitStop = Math.max(0, hitStop - dtIn);
  trauma = Math.max(0, trauma - dtIn * 1.6);
  simTime += dtIn;
  const din = P.demo ? demoInput(simTime) : null;
  const input = din || {
    x: (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0),
    z: (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0),
    run: runToggle !== (keys.has('ShiftLeft') || keys.has('ShiftRight')),     // R / button toggles; Shift inverts while held
  };
  updateController(dt, input);
  // wind: slow direction drift + gusts (deterministic in sim time)
  const ws = windOn ? 1.2 + 1.0 * Math.max(0, Math.sin(simTime * 0.37) * Math.sin(simTime * 1.3 + 1)) : 0;
  const wa = 0.6 + 0.4 * Math.sin(simTime * 0.05);
  wind[0] = Math.cos(wa) * ws; wind[1] = 0; wind[2] = Math.sin(wa) * ws;
  const off = offsets();
  for (const k of ['code', 'model']) {
    const c = chars[k]; if (!c) continue;
    const on = active().includes(k); c.setVisible(on); if (!on) continue;
    const side = new THREE.Vector3(Math.cos(ctl.yaw), 0, -Math.sin(ctl.yaw)).multiplyScalar(off[k]);
    c.root.position.copy(ctl.pos).add(side); c.root.rotation.y = ctl.yaw;
    c.root.updateMatrixWorld(true);
    try { handleEvents(k, c.update(dt, { speed: ctl.speed, grounded: ctl.grounded, vy: ctl.vy, sitting: ctl.sitting }, wind)); }
    catch (e) { logErr(`character ${k}`, e); }
  }
  try { world.updateDummy(dt); updateSparks(dt); updateDust(dt); updateTrails(dt); } catch (e) { logErr('world', e); }
  for (const k of active()) chars[k].updateFlash(dtIn);
  if (primary() && primary().scarf) sfx.setFlutter(primary().scarf.speed(), windOn ? 1 : 0);
}

// ------------------------------------------------------------------------------------------------ HUD + UI
const hud = document.getElementById('hud');
const perf = { frames: [], hitches: 0, longest: 0 };
function updateHud(ft) {
  perf.frames.push(ft); while (perf.frames.length > 240) perf.frames.shift();
  if (ft > 100) perf.hitches++; perf.longest = Math.max(perf.longest, ft);
  if (!P.hud || hud.hidden) return;
  const fr = perf.frames.slice().sort((a, b) => a - b), avg = fr.reduce((a, b) => a + b, 0) / fr.length;
  const info = renderer.info.render, c = primary();
  hud.textContent = `fps ${(1000 / avg).toFixed(0)} | p95 ${fr[Math.floor(fr.length * 0.95)]?.toFixed(1)} ms | max ${perf.longest.toFixed(0)} ms | hitches ${perf.hitches}\n` +
    `${renderer.domElement.width}x${renderer.domElement.height} q=${quality} | draws ${info.calls} | tris ${(info.triangles / 1000).toFixed(1)}k\n` +
    `${mode} | speed ${ctl.speed.toFixed(2)} m/s | slide ${(c?.metrics.footSlide ?? 0).toFixed(2)} | cloth pen ${c?.metrics.clothPen ?? 0} | ik ${(c?.metrics.ikError * 100 || 0).toFixed(1)} cm`;
}

let runBtn = null;
function buildUI() {
  const bar = document.getElementById('actions');
  for (const [name, label, key] of ACTIONS) {
    const b = document.createElement('button'); b.innerHTML = `${label}<kbd>${key}</kbd>`; b.onclick = () => trigger(name); bar.appendChild(b);
  }
  const seg = document.getElementById('charseg');
  for (const m of ['code', 'model', 'both']) {
    const b = document.createElement('button'); b.textContent = { code: 'Code', model: 'Model', both: 'A/B side by side' }[m]; b.dataset.m = m;
    b.onclick = () => { if (m !== 'code' && !chars.model) return; mode = m; for (const k in chars) chars[k].resetSim(); refreshSeg(); };
    seg.appendChild(b);
  }
  const tg = document.getElementById('toggles');
  const tog = (label, get, set) => { const b = document.createElement('button'); const r = () => { b.textContent = label + (get() ? ' ✓' : ''); b.classList.toggle('on', get()); }; b.onclick = () => { set(!get()); r(); }; b.refresh = r; r(); tg.appendChild(b); return b; };
  runBtn = tog('Run (R)', () => runToggle, v => runToggle = v);
  tog('Slow 0.25×', () => timeScale < 1, v => timeScale = v ? 0.25 : 1);
  tog('Wind', () => windOn, v => windOn = v);
  tog('Skeleton', () => showSkel, v => { showSkel = v; syncHelpers(); });
  tog('Colliders', () => showCols, v => { showCols = v; });
  tog('Sound', () => sfx.enabled, v => { sfx.enabled = v; sfx.unlock(); if (sfx.master) sfx.master.gain.value = v ? 0.75 : 0; });
  refreshSeg();
}
function refreshSeg() {
  for (const b of document.querySelectorAll('#charseg button')) { b.classList.toggle('on', b.dataset.m === mode); b.disabled = b.dataset.m !== 'code' && !chars.model; }
}
function syncHelpers() {
  for (const h of helpers) scene.remove(h); helpers.length = 0;
  if (!showSkel) return;
  for (const k in chars) { const h = new THREE.SkeletonHelper(chars[k].src.group); h.material.depthTest = false; h.material.linewidth = 2; scene.add(h); helpers.push(h); }
}
// collider debug lines
const colLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x44ffcc, depthTest: false }));
colLines.frustumCulled = false; scene.add(colLines);
function drawColliders() {
  colLines.visible = showCols; if (!showCols) return;
  const pts = [];
  for (const k of active()) { const c = chars[k]; for (const s of c.lastCaps || []) { pts.push(...s.a, ...s.b); } }
  colLines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
}

addEventListener('keydown', e => {
  if (e.repeat) { if (!e.code.startsWith('Key') && !e.code.startsWith('Arrow') && !e.code.startsWith('Shift')) return; }
  keys.add(e.code); sfx.unlock();
  const map = { Space: 'jump', Digit1: 'cast', Digit2: 'strike', Digit3: 'hurt', Digit4: 'wave', Digit5: 'bow', Digit6: 'sit' };
  if (map[e.code] && !e.repeat) { trigger(map[e.code]); e.preventDefault(); }
  if (e.code === 'KeyH') hud.hidden = !hud.hidden;
  if (e.code === 'KeyR' && !e.repeat) { runToggle = !runToggle; runBtn && runBtn.refresh(); }
});
addEventListener('keyup', e => keys.delete(e.code));
let drag = null;
canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); sfx.unlock(); });
canvas.addEventListener('pointermove', e => { if (!drag) return; camState.yaw -= (e.clientX - drag.x) * 0.006; camState.pitch = Math.max(-0.05, Math.min(1.2, camState.pitch + (e.clientY - drag.y) * 0.004)); drag = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointerup', () => drag = null);
canvas.addEventListener('wheel', e => { camState.dist = Math.max(1.4, Math.min(9, camState.dist * (1 + Math.sign(e.deltaY) * 0.08))); e.preventDefault(); }, { passive: false });

// ------------------------------------------------------------------------------------------------ boot
const msg = document.getElementById('msg');
await addRigged('code', 'assets/codefox/codefox.glb', 'assets/codefox/skeleton.json', [[176, 46, 38], [236, 226, 204]]);
try { await addRigged('model', P.model, P.model.replace(/[^/]+$/, 'skeleton.json'), [[34, 96, 102], [236, 226, 204]]); }
catch (e) {
  if (mode !== 'code') mode = 'code';
  msg.hidden = false;
  msg.innerHTML = 'Model not found (<code>assets/fox/fox.glb</code>). Showing the code-made fox only. ' +
    'The 3D model is "Bonfire Fox Revamped" by SkylarFox.VR (<a href="https://sketchfab.com/3d-models/bonfire-fox-revamped-vrchat-vrm-ready-8e4b1aacb4da41e5a0ab236670023c77" target="_blank" rel="noopener">Sketchfab</a>), not redistributed here. ' +
    '<a href="https://github.com/hieugi/scenewright/tree/main/demos/08-character-control#model" target="_blank" rel="noopener">How to download and build it</a>.';
  console.warn('model', e);
}
if (P.ui) buildUI(); else document.getElementById('ui').hidden = true;
hud.hidden = !P.hud;
// start pose for scripted demos near the dummy
if (P.demo === 'strike') { ctl.pos.set(1.6, 0, 3.2 - 0.95); ctl.yaw = 0; }
updateCamera(0, true);
if (P.view) setView(P.view);

// ------------------------------------------------------------------------------------------------ frame loop + check API
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const ft = now - last; last = now;
  if (!P.manual) {
    const dt = Math.min(0.05, ft / 1000) * timeScale;
    step(dt); updateCamera(dt);
  }
  try { world.followShadow(ctl.pos); } catch (e) { logErr('shadow', e); }
  drawColliders();
  renderer.render(scene, camera);
  updateHud(ft);
}
requestAnimationFrame(frame);

// deterministic replay: re-simulate from 0 at a fixed 60 Hz step up to t, then draw
window.__renderAt = async (t, warm = 0) => {
  if (t < simTime - 1e-6) {
    simTime = 0; demoFired = new Set();
    Object.assign(ctl, { speed: 0, vy: 0, grounded: true, sitting: false }); ctl.pos.set(0, 0, 0); ctl.yaw = 0;
    if (P.demo === 'strike') { ctl.pos.set(1.6, 0, 3.2 - 0.95); }
    for (const k in chars) { chars[k].resetSim(); chars[k].anim = new chars[k].anim.constructor(chars[k].anim.clips); }
    sparks.length = 0; dusts.length = 0; hitStop = 0; trauma = 0; for (const k in trails) { trails[k].hist.length = 0; trails[k].fade = 0; }
  }
  while (simTime < t - 1e-6) step(Math.min(1 / 60, t - simTime));
  updateCamera(0, true); if (P.view) setView(P.view);
  world.followShadow(ctl.pos);
  renderer.render(scene, camera);
  return true;
};
window.__setView = setView;
window.__setCamera = ({ pos, target }) => { camera.position.set(...pos); camera.lookAt(new THREE.Vector3(...target)); renderer.render(scene, camera); };
window.__check = () => ({
  errors: errors.slice(), info: { mode, quality, simTime, models: Object.keys(chars), triangles: Object.fromEntries(Object.entries(chars).map(([k, c]) => [k, c.triangles])) },
  anim: Object.fromEntries(Object.entries(chars).map(([k, c]) => [k, { ...c.metrics, clothBad: c.scarf?.bad ?? 0 }])),
  events: eventLog.slice(-60),
});
window.__trigger = trigger;
window.__debug = { chars, ctl, THREE, camera, scene, sfx };   // for test scripts
window.__ready = true;
