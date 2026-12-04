// Demo 12: a walkable ink wash painting in first person. An invisible brush paints the world on page load (far to
// near), paints what comes within reach and draws the ink back from what is left behind. Still air or a light breeze.
import * as THREE from 'three';
import { InkPost, shared, setObj, flushObj, shoreX } from './ink.js';
import { buildScene, bakePeachImpostors, groundY, objects, AREA, onLand } from './scene.js';
import { Music } from './audio.js';

const Q = new URLSearchParams(location.search);
const errors = [];
const logErr = (where, e) => { errors.push(`${where}: ${e?.message ?? e}`); console.error(where, e); };
window.addEventListener('error', (e) => logErr('window', e.error ?? e.message));

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const q = Q.get('q') ?? 'low';
const dpr = q === 'med' ? Math.min(devicePixelRatio, 1.5) : q === 'high' ? Math.min(devicePixelRatio, 2) : 1;
renderer.setPixelRatio(dpr);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1400);
camera.rotation.order = 'YXZ';
const post = new InkPost(renderer);
if (Q.has('lw')) post.lineW = Number(Q.get('lw'));
const world = buildScene();
const { scene, cards, colliders, temple, sun, boats, geese, gooseMats, fish } = world;
post.water = { material: world.wmat, y: 0 };
bakePeachImpostors(renderer, world.impMats);

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const v = renderer.getDrawingBufferSize(new THREE.Vector2());
  post.setSize(v.x, v.y);
  shared.uPxScale.value = camera.projectionMatrix.elements[5] * v.y * 0.5;
  shared.uViewport.value.set(v.x, v.y);
}
addEventListener('resize', resize);
resize();

// ---------- viewer ----------
const EYE = 1.6;
const me = { x: 0, z: 18.5, yaw: 0, pitch: 0.1, eye: groundY(0, 18.5) + EYE };
const VIEWS = {
  front: { p: [0, null, 18.5], t: [0, 4.4, 0] },
  east: { p: [10.2, null, 10.5], t: [60, 5, 4] },   // the boat sits inside the frame
  west: { p: [-4.5, null, 14.5], t: [-14, 2.0, 10] },
  south: { p: [-3, null, 20.5], t: [-12, 4, 70] },
  nw: { p: [-9, null, 5], t: [-92, 13, -80] },
  bamboo: { p: [-3.4, null, 8.8], t: [-1.5, 4.5, 0] },
  close: { p: [2.7, null, 4.4], t: [0, 5.8, 0] },
  side: { p: [11, null, 8], t: [0, 4.8, 0] },
  low: { p: [0.5, null, 9.2], t: [0, 5.6, 0] },
};
function aim(p, t) {
  me.x = p[0]; me.z = p[2];
  const y = p[1] ?? groundY(p[0], p[2]) + EYE;
  me.eye = y;
  const dx = t[0] - p[0], dy = t[1] - y, dz = t[2] - p[2];
  me.yaw = Math.atan2(-dx, -dz);
  me.pitch = Math.atan2(dy, Math.hypot(dx, dz));
}
const view = Q.get('view') ?? 'front';
const orbit = Q.get('orbit') === '1' || view === 'orbit';
const reel = Q.get('reel');
aim(VIEWS[view]?.p ?? VIEWS.front.p, VIEWS[view]?.t ?? VIEWS.front.t);

// ---------- wind: still air (a painting) or a light breeze ----------
// a light breeze by default (user); ?wind=0 or the B key gives still air, a still painting
const windOn = Q.get('wind') !== '0';
const wind = { target: windOn ? 1 : 0, current: windOn ? 1 : 0 };
function setWind(v) { wind.target = v; }

// ---------- input ----------
const keys = new Set();
let raw = Q.get('raw') === '1';
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyH') hud.hidden = !hud.hidden;
  if (e.code === 'KeyR') raw = !raw;
  if (e.code === 'KeyB') setWind(wind.target ? 0 : 1);
  if (e.code === 'KeyM') music.toggle(); else music.start();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
let drag = null;
const music = new Music();
addEventListener('pointerdown', () => music.start());
canvas.addEventListener('click', () => { if (!orbit && !reel && !matchMedia('(pointer: coarse)').matches) canvas.requestPointerLock?.(); });
const look = (dx, dy, k = 0.0022) => { me.yaw -= dx * k; me.pitch = Math.max(-1.2, Math.min(1.2, me.pitch - dy * k)); };
addEventListener('mousemove', (e) => { if (document.pointerLockElement === canvas) look(e.movementX, e.movementY); });
canvas.addEventListener('pointerdown', (e) => { if (document.pointerLockElement !== canvas) drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
// dragging (no pointer lock): one drag across the window turns a full circle, so the view never stops at the window edge
addEventListener('pointermove', (e) => { if (drag && e.pointerId === drag.id) { look(e.clientX - drag.x, e.clientY - drag.y, (Math.PI * 2) / Math.max(400, innerWidth)); drag.x = e.clientX; drag.y = e.clientY; } });
addEventListener('pointerup', () => { drag = null; });

/** Move to (x, z) if it is allowed: inside the soft circle, on land, out of the temple platform and colliders. */
function walkTo(x, z) {
  const od = Math.hypot(x - AREA.x, z - AREA.z);
  if (od > AREA.r) { x = AREA.x + ((x - AREA.x) / od) * AREA.r; z = AREA.z + ((z - AREA.z) / od) * AREA.r; }
  const H = temple.half + 0.3;
  if (Math.abs(x) < H && Math.abs(z) < H) { if (H - Math.abs(x) < H - Math.abs(z)) x = Math.sign(x) * H; else z = Math.sign(z) * H; }
  for (const c of colliders) {
    const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz);
    if (d < c.r && d > 1e-4) { x = c.x + (dx / d) * c.r; z = c.z + (dz / d) * c.r; }
  }
  const sx = shoreX(z) - 0.7;
  if (x > sx) x = sx;                                       // the lake stops the viewer at the bank
  return [x, z];
}

function move(dt) {
  const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const s = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  if (keys.has('ArrowLeft') || keys.has('KeyQ')) me.yaw += 1.6 * dt;
  if (keys.has('ArrowRight') || keys.has('KeyE')) me.yaw -= 1.6 * dt;
  let vx = 0, vz = 0;
  if (f || s) {
    const sp = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 4.5 : 2.2;
    const l = Math.hypot(f, s), sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
    vx = ((-sin * f + cos * s) / l) * sp;
    vz = ((-cos * f - sin * s) / l) * sp;
  }
  const ox = me.x - AREA.x, oz = me.z - AREA.z, od = Math.hypot(ox, oz);
  if (od > AREA.r - 1.2) {                                  // soft bound: outward speed fades in the last metre
    const nx = ox / od, nz = oz / od, out = vx * nx + vz * nz;
    if (out > 0) { const k = Math.min(1, (od - (AREA.r - 1.2)) / 1.2); vx -= nx * out * k; vz -= nz * out * k; }
  }
  [me.x, me.z] = walkTo(me.x + vx * dt, me.z + vz * dt);
  me.eye += (groundY(me.x, me.z) + EYE - me.eye) * Math.min(1, dt * 10);
}

// a scripted walk through the world for frame runs (?reel=tour)
const TOUR = [[0, 18.5], [-6, 15], [-11, 13], [-14, 8], [-10, 2], [-6, -5], [0, -7], [6, -5], [11, 2], [12, 9], [8, 16], [0, 21], [-6, 21], [-2, 17]];
const tourCurve = new THREE.CatmullRomCurve3(TOUR.map(([x, z]) => new THREE.Vector3(x, 0, z)), true);
function tourAt(t) {
  const u = (t / 150) % 1, p = tourCurve.getPointAt(u), d = tourCurve.getTangentAt(u);
  const [x, z] = walkTo(p.x, p.z);
  me.x = x; me.z = z; me.eye = groundY(x, z) + EYE;
  me.yaw = Math.atan2(-d.x, -d.z) + 0.35 * Math.sin(t * 0.21);
  me.pitch = 0.06;
}

// ---------- reveal: the invisible brush ----------
const R_IN = 22, R_OUT = 30, GROUND_IN = 5, GROUND_OUT = 8, INTRO = 7.5;
const introOn = (Q.get('intro') !== '0' && !Q.has('view') && !reel) || Q.get('intro') === '1';
// the whole painting is brushed in once, on load (user, round 15); ground washes fade near the viewer in their shader
function want(o) { o.w = 1; return 1; }
function planIntro(px, pz) {
  const by = (k) => objects.filter((o) => o.kind === k).map((o) => [o, Math.hypot(o.cx - px, o.cz - pz)]).sort((a, b) => b[1] - a[1]);
  const sched = (list, t0, t1) => list.forEach(([o], i) => (o.start = t0 + ((t1 - t0) * i) / Math.max(1, list.length - 1)));
  sched(by('far'), 0.3, 3.2);
  sched(by('near'), 3.0, 5.6);
  sched(by('ground'), 5.4, 6.6);
  objects[0].start = 0;
}
function resetReveal(px, pz) {
  for (const o of objects) {
    o.w = undefined;
    const w = want(o, px, pz);
    o.p = introOn ? (o.kind === 'always' ? 1 : 0) : w;
  }
  if (introOn) planIntro(px, pz); else objects.forEach((o) => (o.start = 0));
}
let revealDone = false;
function updateReveal(dt, t, px, pz) {
  if (revealDone) return;                                     // nothing changes after the opening: no texture upload
  let all = true;
  for (const o of objects) {
    const w = o.kind === 'always' ? 1 : want(o, px, pz) * (t >= o.start ? 1 : 0);
    if (w > o.p) o.p = Math.min(w, o.p + dt / 1.8); else if (w < o.p) o.p = Math.max(w, o.p - dt / 2.4);
    setObj(o.id, o.p, o.y0, o.y1, o.order);
    if (o.p < 1) all = false;
  }
  flushObj();
  revealDone = all;
}

// ---------- creatures and moving things ----------
const G0 = new THREE.Vector3(-170, 46, -115), G1 = new THREE.Vector3(230, 60, -35);
function updateLife(t) {
  // geese: a skein crosses the sky every 60 s, in a V, wings beating out of step
  const cyc = 60, fly = 46, k = ((t - 4) % cyc + cyc) % cyc, u = k / fly;
  const dir = G1.clone().sub(G0).normalize(), side = new THREE.Vector3(-dir.z, 0, dir.x);
  geese.forEach((g, i) => {
    g.visible = u > 0 && u < 1 && t > 4;
    if (!g.visible) return;
    const rank = Math.ceil(i / 2), s = i % 2 ? 1 : -1;
    g.position.copy(G0).lerp(G1, u).addScaledVector(dir, -rank * 3.4).addScaledVector(side, s * rank * 2.6);
    g.position.y += Math.sin(t * 0.7 + i) * 0.4;
    g.scale.setScalar(1.6);
    g.quaternion.copy(camera.quaternion);
    const ph = (t * 2.6 + i * 0.37) % 1;
    g.material = gooseMats[ph < 0.33 ? 0 : ph < 0.5 ? 1 : ph < 0.83 ? 2 : 1];
  });
  // carp circling under the surface near the bank
  fish.forEach((f) => {
    const { cx, cz, rr, sp } = f.userData;
    const a = cx + t * sp;
    f.position.x = cx + Math.cos(a) * rr;
    f.position.z = cz + Math.sin(a) * rr;
    const sg = Math.sign(sp);
    f.rotation.y = Math.atan2(-Math.cos(a) * sg, -Math.sin(a) * sg) + Math.sin(t * 3.5 + cx) * 0.12;
  });
  // the boat rocks only in the breeze; in still air it sits on a mirror
  const w = wind.current;
  boats.forEach((boat, i) => {
    boat.rotation.z = Math.sin(t * 1.25 + i * 2) * 0.05 * w;
    boat.rotation.x = Math.sin(t * 0.9 + 1 + i) * 0.025 * w;
    boat.position.y = 0.02 + Math.sin(t * 1.1 + i) * 0.04 * w;
  });
}

function placeCamera(t) {
  if (orbit) {
    const a = Q.has('a') ? (Number(Q.get('a')) * Math.PI) / 180 : (t * Math.PI * 2) / 60;
    camera.position.set(Math.sin(a) * 15, 3.4, Math.cos(a) * 15);
    camera.lookAt(0, 5.2, 0);
  } else {
    camera.position.set(me.x, me.eye, me.z);
    camera.rotation.set(me.pitch, me.yaw, 0);
  }
  camera.updateMatrixWorld();
  shared.uCam.value.copy(camera.position);
  { const f = new THREE.Vector3(); camera.getWorldDirection(f); f.y = 0; if (f.lengthSq() > 1e-6) { f.normalize(); shared.uCamFwd.value.set(f.x, f.z); } }
  for (const c of cards) c.rotation.y = Math.atan2(camera.position.x - c.position.x, camera.position.z - c.position.z);
  sun.quaternion.copy(camera.quaternion);
}

// ---------- simulation step (shared by the live loop and __renderAt) ----------
let simT = 0;
function step(dt) {
  simT += dt;
  if (reel === 'tour') tourAt(simT);
  else if (!orbit) move(dt);
  wind.current += (wind.target - wind.current) * (1 - Math.exp(-dt * 1.3));
  if (Math.abs(wind.current - wind.target) < 1e-3) wind.current = wind.target;
  shared.uWind.value = wind.current * wind.current * (3 - 2 * wind.current);
  shared.uDrift.value.addScaledVector(shared.uWindDir.value, wind.current * dt * 0.8);
  shared.uTime.value = simT;
  music.update(wind.current);
  const px = orbit ? camera.position.x : me.x, pz = orbit ? camera.position.z : me.z;
  updateReveal(dt, simT, px, pz);
}
function frame() {
  try {
    placeCamera(simT);
    updateLife(simT);
    post.render(scene, camera, raw);
  } catch (e) { logErr('frame', e); }
}

// ---------- HUD ----------
const hud = document.getElementById('hud');
hud.hidden = Q.get('hud') !== '1';
const times = [];
function drawHud(dt) {
  times.push(dt * 1000);
  if (times.length > 120) times.shift();
  if (hud.hidden) return;
  const s = [...times].sort((a, b) => a - b), avg = times.reduce((a, b) => a + b, 0) / times.length;
  const v = renderer.getDrawingBufferSize(new THREE.Vector2());
  const drawn = objects.filter((o) => o.p > 0.99).length;
  hud.textContent = `fps ${(1000 / avg).toFixed(0)}  p95 ${s[Math.floor(s.length * 0.95)]?.toFixed(1)} ms  max ${s[s.length - 1]?.toFixed(1)}\n` +
    `${v.x}x${v.y} dpr ${dpr}  calls ${post.info.calls}  tris ${(post.info.triangles / 1000).toFixed(1)}k\n` +
    `pos ${me.x.toFixed(1)} ${me.eye.toFixed(1)} ${me.z.toFixed(1)}  painted ${drawn}/${objects.length}  wind ${wind.current.toFixed(2)}  ${raw ? 'RAW' : 'ink'}`;
}

// ---------- loop ----------
resetReveal(me.x, me.z);
let last = performance.now();
function tick(now) {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  try { step(dt); } catch (e) { logErr('step', e); }
  frame();
  drawHud(dt);
  requestAnimationFrame(tick);
}
document.getElementById('loading').remove();
if (Q.get('manual') === '1') { step(0); frame(); } else requestAnimationFrame(tick);
const hint = document.getElementById('hint');
if (!orbit && !Q.has('view') && !reel) { hint.style.opacity = 1; setTimeout(() => (hint.style.opacity = 0), 7000); }

// ---------- page contract (scenewright-director conventions.md) ----------
/** Deterministic: replays the simulation from 0 to t in fixed steps (reveal, wind, tour), then renders. */
window.__renderAt = async (t) => {
  if (t < simT) {
    simT = 0; shared.uDrift.value.set(0, 0);
    aim(VIEWS[view]?.p ?? VIEWS.front.p, VIEWS[view]?.t ?? VIEWS.front.t);
    revealDone = false;
    resetReveal(me.x, me.z);
    wind.current = windOn ? 1 : 0;
  }
  while (simT < t - 1e-6) step(Math.min(1 / 30, t - simT));
  frame();
};
window.__ctx = { scene, camera, THREE, renderer };
window.__ready = true;
window.__setCamera = (p, t) => { aim(p, t); placeCamera(simT); };
window.__setWind = (v) => setWind(v ? 1 : 0);
window.__check = () => {
  const px = me.x, pz = me.z, settled = simT > INTRO + 3;
  const dist = (o) => Math.hypot(o.cx - px, o.cz - pz);
  const near = objects.filter((o) => o.kind === 'near'), ground = objects.filter((o) => o.kind === 'ground');
  const red = [];
  scene.traverse((o) => { if (['sun', 'blossom', 'petals'].includes(o.name)) red.push(o.name); });   // includes the petals afloat
  return {
    errors,
    info: { render: post.info },
    view: orbit ? 'orbit' : reel ? `reel:${reel}` : view,
    t: +simT.toFixed(2),
    camera: { pos: camera.position.toArray().map((v) => +v.toFixed(2)), onLand: onLand(me.x, me.z) },
    wind: { target: wind.target, current: +wind.current.toFixed(3) },
    // limbs of the walkable grove hanging at eye height away from their trunk (the viewer would walk through them)
    limbCollisions: world.limbStats,
    limbsAtEye: (() => {
      const st = scene.getObjectByName('strokes').geometry, P = st.attributes.position, O = st.attributes.aObj;
      let n = 0;
      for (let i = 0; i < P.count; i += 2) {
        const o = objects[O.getX(i)];
        if (!o || o.kind !== 'near' || !o.name.startsWith('peach')) continue;
        const y = P.getY(i), dx = P.getX(i) - o.cx, dz = P.getZ(i) - o.cz;
        if (y > 0.4 && y < 1.9 && Math.hypot(dx, dz) > 1.0 && Math.hypot(P.getX(i) - AREA.x, P.getZ(i) - AREA.z) < AREA.r) n++;
      }
      return n;
    })(),
    audio: (() => { const ts = [...(music.times || [])].sort((x, y) => x - y), now = music.ctx?.currentTime ?? 0, past = ts.filter((x) => x <= now);
      let gap = 0; for (let i = 1; i < past.length; i++) gap = Math.max(gap, past[i] - past[i - 1]);
      return { started: music.started, muted: music.muted, notes: past.length, maxGap: +gap.toFixed(2), seconds: +now.toFixed(1) }; })(),
    petals: { visible: wind.current > 0.01 ? scene.getObjectByName('petals').geometry.attributes.position.count : 0 },
    red: { sources: [...new Set(red)] },
    reveal: settled ? {
      objects: objects.length,
      unpainted: objects.filter((o) => o.p < 0.999).map((o) => o.name),   // after the opening, everything is painted
      done: revealDone,
    } : { settling: true },
  };
};
