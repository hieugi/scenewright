// Early-morning forest — flying with a ladybug. Three.js r170, WebGL2, "light" profile, hand-painted anime background style; only the subject (ladybug)
// is built and shaded realistically (round 2, SCENE-BRIEF §8).
// Page contract (scenewright-director conventions.md): ?hud=1 ?q=auto|low|med|high ?seed= ?t= ?manual=1 + __renderAt ?check=1 + __check
// ?clay=1 ?view=<sun|away|forest|stream|river|lake|meadow|deer|birds|turn> + __jumpTo ?<part>=0 (shafts, water, creatures, audio)
// ?view=bug: bug held still at t, camera orbits it (&az= &el= degrees, &dist= m; &bg=grey grey background; &pose=rest elytra closed, wings still;
// &bugcam=behind|side|front34|top: same camera angles as ladybug-ref/render.py, to compare with model renders).
// window.__ready, __setCamera, __pathClearance, __biomeSchedule.
import * as THREE from 'three';
import { Flight, SUN_DIR, CHUNK, KIND_VI, pathPolyline, WING_HZ } from './flight.js';
import { fnv1a } from './core.js';
import { makeUniforms, skyMaterial, groundMaterial, TIME_WRAP } from './shaders.js';
import { Shrines } from './shrine.js';
import { noiseTexture } from './textures.js';
import { World } from './world.js';
import { Water } from './water.js';
import { buildBug, BUG_UNIT } from './bug.js';
import { Post } from './post.js';
import { chunkTrees, treeClearance, shrineClearance } from './placement.js';
const shTmp = [];

const qs = new URLSearchParams(location.search);
const MANUAL = qs.get('manual') === '1', CHECK = qs.get('check') === '1', CLAY = qs.get('clay') === '1';
const FREEZE = qs.has('freeze') ? +qs.get('freeze') : null; // ?freeze=<t>: camera and ladybug held at t, everything else runs on time (flicker measurement)
const BUGVIEW = qs.get('view') === 'bug', GREY = BUGVIEW && qs.get('bg') === 'grey', REST = BUGVIEW && qs.get('pose') === 'rest', BUGCAM = qs.get('bugcam');
const BUG_T0 = +(qs.get('t') || 30);
const off = (k) => qs.get(k) === '0';
const errors = [], errOnce = new Map();
const clock = { t: +(qs.get('t') || 0), last: performance.now(), dt: 1 / 60 };
function report(sys, e) {
  const msg = `${sys}: ${e && e.message ? e.message : e}`;
  const n = (errOnce.get(sys) || 0) + 1; errOnce.set(sys, n);
  if (n <= 3) { errors.push({ t: +clock.t.toFixed(2), msg }); console.error(msg, e && e.stack); }
  return n;
}
window.addEventListener('error', (e) => { errors.push({ msg: 'window: ' + e.message }); showErr(e.message); });
window.addEventListener('unhandledrejection', (e) => { errors.push({ msg: 'promise: ' + (e.reason && e.reason.message || e.reason) }); showErr(String(e.reason)); });
function showErr(m) { const el = document.getElementById('err'); if (el && !window.__ready) { el.style.display = 'block'; el.textContent = 'Startup error: ' + m; } }

// ---------- loading: progress bar driven by the compositor (perf.md §6)
const bar = document.getElementById('loadbar'), msgEl = document.getElementById('loadmsg');
let barFrom = 0;
async function say(msg, to) {
  msgEl.textContent = msg;
  const a = bar.animate([{ transform: `scaleX(${barFrom})` }, { transform: `scaleX(${to})` }], { duration: 500, fill: 'forwards', easing: 'ease-out' });
  barFrom = to; await a.ready; await new Promise((r) => setTimeout(r, 16));
}

// ---------- seed: a different flight path on each load; ?seed= is repeatable
const seedStr = qs.get('seed') || String(Math.floor(Math.random() * 1e6));
const SEED = /^\d+$/.test(seedStr) ? (+seedStr >>> 0) : fnv1a(seedStr);
const F = new Flight(SEED);
F.setSway(qs.has('sway') ? +qs.get('sway') : 0.5); // ?sway=0…1: bug sway amount (round 4)

// ---------- quality tier: chosen at load then locked. Tiers differ only in resolution, MSAA, grass density, load range — not in lighting
let q = qs.get('q') || 'auto';
const qAuto = q === 'auto'; if (qAuto) q = 'med';
const QUAL = {
  low: { pr: 0.75, msaa: 0, a2c: false, loadR: 150, veg: 0.6 },
  med: { pr: 1.0, msaa: 2, a2c: true, loadR: 160, veg: 1.0 },
  high: { pr: 1.5, msaa: 4, a2c: true, loadR: 165, veg: 1.0 },
};
const QQ = { ...(QUAL[q] || QUAL.med) };

// ---------- renderer, camera
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: MANUAL || CHECK });
let pr = Math.min(window.devicePixelRatio || 1, QQ.pr) * (+qs.get('scale') || 1);
renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight, false);
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // tone map + gamma done in the composite pass
renderer.toneMapping = THREE.NoToneMapping;
renderer.info.autoReset = false;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(+(qs.get('fov') || 56), innerWidth / innerHeight, 0.08, 700); // ?fov= only for close-up captures
const U = makeUniforms();
U.uSunDir.value.set(...SUN_DIR); U.uClay.value = CLAY ? 1 : 0; U.uA2C.value = QQ.a2c && QQ.msaa > 0 ? 1 : 0;
const post = new Post(renderer, QQ);
const G = { THREE, scene, camera, renderer, U, F, QQ, q, report, off, clay: CLAY };
window.__G = G;

let world, water, bug, sky, shrines, creatures = null, audio = null;
const bugScene = new THREE.Scene(), bugCam = new THREE.PerspectiveCamera(56, 1, 0.004, 2);
const origin = [0, 0];
const pose = {};
const wingState = { beating: false, intensity: 0 }; // subject wing state: the image (wing fan) and the wing sound both read it
const run = { minBugTrunk: 1e9, minCamTrunk: 1e9, minBugGround: 1e9, minCamGround: 1e9, rebases: 0, frames: 0, curBug: 0, curCam: 0 };

async function build() {
  await say('Generating textures…', 0.15);
  U.uNoise.value = noiseTexture();
  await say('Drawing the flight path…', 0.3);
  F.pose(clock.t);
  world = new World(G); water = new Water(G); G.world = world;
  shrines = new Shrines(G); shrines.mat = groundMaterial(U); shrines.mat.side = THREE.DoubleSide;
  sky = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 16), skyMaterial(U)); sky.frustumCulled = false; sky.renderOrder = -1; scene.add(sky);
  bug = buildBug(G, { open: REST ? 0 : 1 }); bugScene.add(bug.root); G.bug = bug;
  if (REST) { bug.fan.visible = false; } // rest pose: hindwings folded under the elytra
  if (GREY) { world.root.visible = false; water.root.visible = false; shrines.root.visible = false; sky.visible = false; bug.mat.uniforms.uGrey.value = 1; renderer.setClearColor(new THREE.Color(0.52, 0.52, 0.56)); U.uSunCol.value.setRGB(1.9, 1.9, 1.85); }
  if (off('shafts')) world.shafts.visible = false;
  try { const m = await import('./creatures.js'); if (!off('creatures') && !GREY) creatures = m.buildCreatures(G); } catch (e) { report('creatures load', e); }
  await say('Planting the forest around the flight path…', 0.5);
  applyFrame(clock.t, 0, true);
  await say('Compiling shaders…', 0.85);
  renderer.compile(scene, camera); renderer.compile(bugScene, bugCam);
}

// ---------- apply state at t (pure: depends only on t, not on the previous frame)
const _up = new THREE.Vector3(), _f = new THREE.Vector3(), _x = new THREE.Vector3(), _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _w = new THREE.Vector3();
const BODY_PITCH = 22 * Math.PI / 180; // body pitched up in flight (SCENE-BRIEF 8.3: 20–40°)
// camera angles of ladybug-ref/render.py (Blender, model imported Y-up) converted to the model frame: (bx, by, bz) → (bx, bz, −by)
const BUG_CAMS = { behind: [[0, 5, 11], [0, 1, 0]], side: [[12, 1, -0.2], [0, 1, 0]], front34: [[7, 5, -9], [0, 1, 0]], top: [[0, 14, -0.2], [0, 0, -1]] };
const modelToLocal = (x, y, z) => [-x, z - 0.85, y - 0.2];
function applyFrame(t, dt, sync) {
  const tp = BUGVIEW ? BUG_T0 : FREEZE !== null ? FREEZE : t;
  F.rewindIfNeeded(F.sAt(tp) - 400);
  F.pose(tp, pose);
  if (BUGVIEW && !REST) F.wander(t, pose.wob); // ?view=bug: the bug stays in place, but the body still sways and the wings still beat with t
  // origin shifted with the camera: multiple of 1024 m (deterministic by position ⇒ __renderAt is reproducible)
  const ox = Math.round(pose.cam[0] / 1024) * 1024, oz = Math.round(pose.cam[2] / 1024) * 1024;
  if (ox !== origin[0] || oz !== origin[1]) { origin[0] = ox; origin[1] = oz; world.rebase(ox, oz); water.rebase(ox, oz); shrines.rebase(ox, oz); if (creatures) creatures.rebase(ox, oz); run.rebases++; }
  U.uAtlasOff.value.set(((ox % 512) + 512) % 512, ((oz % 512) + 512) % 512);
  // ladybug body: along the flight path tangent + slight sway, banking into turns; body pitched ~30°
  const W = pose.wob, hd = pose.heading + W.yaw, cp = Math.cos(pose.pitch);
  _f.set(Math.cos(hd) * cp, Math.sin(pose.pitch), Math.sin(hd) * cp).normalize();
  const b = (REST ? 0 : pose.bank + W.roll), nx = -Math.sin(hd), nz = Math.cos(hd); _up.set(nx * Math.sin(b), Math.cos(b), nz * Math.sin(b));
  _x.crossVectors(_up, _f).normalize(); _up.crossVectors(_f, _x).normalize();
  _m.makeBasis(_x, _up, _f); bug.root.quaternion.setFromRotationMatrix(_m);
  bug.body.rotation.set(REST ? 0 : -(BODY_PITCH + W.pitch), 0, 0);
  bug.root.position.set(0, 0, 0); bug.root.updateMatrixWorld(true);
  // camera: behind by default (flight.pose); ?view=bug: orbit the still bug
  const cam = pose.cam.slice(), tgt = pose.target.slice(); let up = null;
  if (BUGVIEW) {
    if (BUGCAM && BUG_CAMS[BUGCAM]) {
      const [cpM, upM] = BUG_CAMS[BUGCAM];
      _v.set(...modelToLocal(...cpM)).applyMatrix4(bug.body.matrixWorld); // body matrixWorld already includes the BUG_UNIT scale
      _w.set(...modelToLocal(0, 0, 0)).applyMatrix4(bug.body.matrixWorld);
      if (camera.fov !== 30.2) { camera.fov = 30.2; camera.updateProjectionMatrix(); } // 50 mm lens, 36 mm sensor, 4:3 frame like render.py
      for (let i = 0; i < 3; i++) { cam[i] = pose.bug[i] + _v.getComponent(i); tgt[i] = pose.bug[i] + _w.getComponent(i); }
      up = new THREE.Vector3(-upM[0], upM[2], upM[1]).transformDirection(bug.body.matrixWorld);
    } else {
      const az = (qs.has('az') ? +qs.get('az') : 25 * (t - BUG_T0)) * Math.PI / 180, el = (+(qs.get('el') || 15)) * Math.PI / 180, dist = +(qs.get('dist') || 0.05);
      _v.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(dist).applyQuaternion(bug.root.quaternion);
      for (let i = 0; i < 3; i++) { cam[i] = pose.bug[i] + _v.getComponent(i); tgt[i] = pose.bug[i]; }
      up = _up.clone();
    }
  }
  camera.position.set(cam[0] - ox, cam[1], cam[2] - oz);
  const chd = pose.camHeading, cnx = -Math.sin(chd), cnz = Math.cos(chd);
  if (up) camera.up.copy(up); else { const cr = pose.camRoll; camera.up.set(cnx * Math.sin(cr), Math.cos(cr), cnz * Math.sin(cr)); }
  camera.lookAt(tgt[0] - ox, tgt[1], tgt[2] - oz);
  camera.updateMatrixWorld();
  // bug pass: camera-relative coordinates (float32 precision on the GPU for a 7 mm object), near 4 mm
  bugCam.quaternion.copy(camera.quaternion); bugCam.position.set(0, 0, 0); bugCam.fov = camera.fov; bugCam.aspect = camera.aspect; bugCam.near = 0.004; bugCam.far = 2; bugCam.updateProjectionMatrix(); bugCam.updateMatrixWorld();
  bug.root.position.set(pose.bug[0] - cam[0], pose.bug[1] - cam[1], pose.bug[2] - cam[2]); bug.root.updateMatrixWorld(true);
  if (GREY) { _v.set(...modelToLocal(0.575, 0.788, 0.219)).normalize().transformDirection(bug.body.matrixWorld); U.uSunDir.value.copy(_v); }
  U.uCamPos.value.copy(camera.position);
  U.uTime.value = ((t % TIME_WRAP) + TIME_WRAP) % TIME_WRAP;
  U.uFogDist.value = 58 + 120 * pose.open; // round 3: forest closes in nearer, open areas see farther
  U.uClose.value = 0.92 * (1 - Math.min(1, Math.max(0, (pose.open - 0.05) / 0.5))); // open areas (meadow, lake): see farther, less murky (pose.open is smooth in s ⇒ no jumps)
  try {
    const mu = bug.mat.uniforms, sun = bugSun();
    mu.uBugVis.value = GREY ? 1 : sun.vis; mu.uCover.value = GREY ? 0 : sun.cover; mu.uOpenSky.value = pose.open;
    mu.uBugWP.value.set(pose.bug[0] - ox, pose.bug[1], pose.bug[2] - oz);
    // wingbeat intensity (like a game RTPC): climbing, turning ⇒ stronger; drives both the on-screen wing fan amplitude and the wing sound gain
    const fu = bug.fmat.uniforms, turn = REST ? 0 : pose.bank;
    wingState.beating = !REST; wingState.intensity = Math.min(1.3, Math.max(0.7, 0.88 + 2.2 * Math.max(0, pose.pitch) + 0.45 * Math.abs(pose.bank) + 1.5 * (W.amp - 1)));
    fu.uAmp.value = 1.22 * (0.93 + 0.07 * wingState.intensity) * W.amp; fu.uAmpL.value = 1 - 0.1 * turn; fu.uAmpR.value = 1 + 0.1 * turn; // turning: asymmetric beat amplitude on the two sides
  } catch (e) { report('bug', e); }
  // world
  try { world.update(pose.cam, [Math.cos(pose.camHeading), Math.sin(pose.camHeading)], sync ? 1e9 : 5, sync); world.cull(pose.cam); } catch (e) { report('world', e); }
  try { if (!off('water')) water.update(pose.cam[0], pose.cam[2], t); } catch (e) { report('water', e); }
  try { if (!off('shrine')) shrines.update(pose.s); } catch (e) { report('shrine', e); }
  try { if (creatures && !creatures.dead) creatures.update(t, pose, origin); } catch (e) { if (report('creatures', e) > 20) creatures.dead = true; }
  sky.position.copy(camera.position);
  // clearance (tracked over the whole run)
  try {
    if (run.frames++ % 3 === 0 || sync) {
      const a = world.nearestTrunk(pose.bug[0], pose.bug[2]), c = world.nearestTrunk(pose.cam[0], pose.cam[2]);
      run.curBug = a.d; run.curCam = c.d;
      if (a.d < run.minBugTrunk) run.minBugTrunk = a.d; if (c.d < run.minCamTrunk) run.minCamTrunk = c.d;
      const gd = pose.bug[1] - F.groundEff(pose.bug[0], pose.bug[2]), gc = pose.cam[1] - F.groundEff(pose.cam[0], pose.cam[2]);
      if (gd < run.minBugGround) run.minBugGround = gd; if (gc < run.minCamGround) run.minCamGround = gc;
    }
    if (F.events.length > 48 || F.creatures.length > 64) F.pruneEvents(pose.s); // the event list does not grow with run time
  } catch (e) { report('check', e); }
}
// sun on the bug: sample the chunk atlas (average of a few points along the path ⇒ soft transition through trunk shadows); canopy cover for reflections
function bugSun() {
  let s = 0, cv = 0, n = 0;
  for (let i = -2; i <= 2; i++) {
    const x = pose.bug[0] + Math.cos(pose.heading) * i * 0.35, z = pose.bug[2] + Math.sin(pose.heading) * i * 0.35;
    const sl = world.live.get(Math.floor(x / CHUNK) + ',' + Math.floor(z / CHUNK)); if (!sl || !sl.C) continue;
    const A = 128, ii = Math.min(A - 1, Math.floor((x - sl.x0) / CHUNK * A)), jj = Math.min(A - 1, Math.floor((z - sl.z0) / CHUNK * A));
    s += sl.C.atlas[(jj * A + ii) * 4] / 255; cv += sl.C.atlas[(jj * A + ii) * 4 + 1] / 255; n++;
  }
  const v = n ? s / n : 1, h = pose.bug[1] - F.ground(pose.bug[0], pose.bug[2]);
  return { vis: Math.min(1, 0.12 + 0.88 * (v + (1 - v) * Math.min(1, Math.max(0, (h - 3) / 9)))), cover: n ? cv / n : 0.5 };
}

// ---------- robust frame loop: rAF on the first line, each subsystem has its own try/catch
const perf = { frames: [], hitches: 0, lastHud: 0 };
let running = !MANUAL;
function frame(now) {
  if (running) requestAnimationFrame(frame);
  const raw = Math.max(0, (now - clock.last) / 1000), dt = Math.min(0.1, raw); clock.last = now;
  clock.t += dt; clock.dt = dt;
  renderer.info.reset();
  try { applyFrame(clock.t, dt, false); } catch (e) { report('apply', e); }
  try { post.render(scene, camera, clock.t, pose.open, bugScene, bugCam); } catch (e) { report('render', e); }
  perf.frames.push(raw * 1000); if (raw > 0.1 && clock.t > 3) perf.hitches++;
  if (perf.frames.length > 240) perf.frames.shift();
  try { if (audio && audio.update) audio.update(clock.t); } catch (e) { if (report('audio', e) > 20) audio = null; }
  try { hud(now); } catch (e) { report('hud', e); }
}

// ---------- HUD
const hudEl = document.getElementById('hud');
let hudOn = qs.get('hud') === '1';
const gl = renderer.getContext();
let gpuName = '';
try { const ext = gl.getExtension('WEBGL_debug_renderer_info'); gpuName = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ''; } catch (e) { /* ignore */ }
function hud(now) {
  hudEl.style.display = hudOn ? 'block' : 'none';
  if (!hudOn || now - perf.lastHud < 250) return;
  perf.lastHud = now;
  const f = perf.frames.slice(), n = f.length || 1, avg = f.reduce((a, b) => a + b, 0) / n;
  const sorted = f.slice().sort((a, b) => a - b), p95 = sorted[Math.floor(n * 0.95)] || 0, mx = sorted[n - 1] || 0;
  const info = renderer.info, mem = performance.memory ? (performance.memory.usedJSHeapSize / 1048576).toFixed(0) + ' MB' : '—';
  hudEl.textContent = `fps ${(1000 / avg).toFixed(1)}  p95 ${p95.toFixed(1)} ms  max ${mx.toFixed(0)} ms  hitches>100ms ${perf.hitches}\n`
    + `render ${renderer.domElement.width}×${renderer.domElement.height} / display ${innerWidth}×${innerHeight}  q=${q}${qAuto ? ' (auto, ' + (qLocked ? 'locked' : 'measuring') + ')' : ' (locked)'}  MSAA ${QQ.msaa}\n`
    + `draw ${info.render.calls}  triangles ${(info.render.triangles / 1000).toFixed(0)}k  GPU ${gpuName}\n`
    + `seed ${seedStr}  zone ${KIND_VI[F.biomeAtS(pose.s)]}  speed ${pose.v.toFixed(1)} m/s  height ${(pose.bug[1] - F.groundEff(pose.bug[0], pose.bug[2])).toFixed(1)} m  distance ${(pose.s / 1000).toFixed(2)} km  t ${clock.t.toFixed(0)} s\n`
    + `wings ${WING_HZ.toFixed(2)} Hz (E2) · intensity ${wingState.intensity.toFixed(2)}${audio ? ' · gain ' + audio.stats().wingGain : ''}\n`
    + `wings ${WING_HZ.toFixed(2)} Hz (E2)  intensity ${wingState.intensity.toFixed(2)}${audio ? '  wing gain ' + audio.stats().wingGain : ''}\n`
    + `chunks ${world.liveCount()} (pending ${world.pending})  geo ${info.memory.geometries}  tex ${info.memory.textures}  JS ${mem}  trunk gap ${run.curBug.toFixed(1)} m`;
}
let qLocked = !qAuto;
function autoQuality() {
  if (qLocked || MANUAL) return;
  const f = perf.frames.slice(-90); if (f.length < 90) return;
  const avg = f.reduce((a, b) => a + b, 0) / f.length;
  if (avg > 26) { pr = Math.min(devicePixelRatio || 1, 0.75); renderer.setPixelRatio(pr); QQ.msaa = 0; q = 'low'; post.main.samples = 0; U.uA2C.value = 0; post.main.dispose(); resize(); }
  else if (avg < 12 && (devicePixelRatio || 1) > 1) { pr = Math.min(devicePixelRatio, 1.5); renderer.setPixelRatio(pr); q = 'high'; resize(); }
  qLocked = true;
}
function resize() {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight, false);
  const v = renderer.getDrawingBufferSize(new THREE.Vector2()); post.setSize(v.x, v.y);
}

// ---------- audio: only starts after the first click; has a mute button
let audioWanted = !off('audio'), muted = false, audioStarting = false, wingSound = qs.get('wingsound') !== '0', musicOn = qs.get('music') !== '0';
async function startAudio() {
  if (audio || audioStarting || !audioWanted || MANUAL) return;
  audioStarting = true;
  try { const m = await import('./audio.js'); audio = await m.startAudio(G, () => clock.t, () => wingState, () => pose); audio.setMuted(muted); audio.setWing(wingSound); audio.setMusic(musicOn); document.getElementById('hint').style.display = 'none'; }
  catch (e) { report('audio', e); audio = null; audioWanted = false; }
  audioStarting = false; updateMuteBtn();
}
function toggleMute() { if (!audio) { muted = false; startAudio(); return; } muted = !muted; audio.setMuted(muted); updateMuteBtn(); }
function updateMusicBtn() { const b = document.getElementById('btnMusic'); b.textContent = musicOn ? 'Music: on' : 'Music: off'; b.classList.toggle('on', musicOn); }
function updateWingBtn() { const b = document.getElementById('btnWing'); b.textContent = wingSound ? 'Wing sound: on' : 'Wing sound: off'; b.classList.toggle('on', wingSound); }
function updateMuteBtn() { const b = document.getElementById('btnMute'); b.textContent = audio && !muted ? 'Sound: on' : 'Sound: off'; b.classList.toggle('on', !!audio && !muted); }
G.getAudio = () => audio;
function buildUI() {
  const panel = document.getElementById('panel');
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'btnMute') toggleMute();
    else if (b.id === 'btnMusic') { musicOn = !musicOn; if (audio) audio.setMusic(musicOn); else startAudio(); updateMusicBtn(); }
    else if (b.id === 'btnWing') { wingSound = !wingSound; if (audio) audio.setWing(wingSound); updateWingBtn(); }
    else if (b.id === 'btnHud') { hudOn = !hudOn; b.classList.toggle('on', hudOn); }
    else if (b.id === 'btnNew') { const u = new URL(location.href); u.searchParams.delete('seed'); u.searchParams.delete('t'); u.searchParams.delete('view'); location.href = u.toString(); }
    else if (b.id === 'btnHide') { panel.classList.toggle('min'); b.textContent = panel.classList.contains('min') ? 'Show' : 'Hide'; }
  });
  window.addEventListener('pointerdown', () => startAudio());
  window.addEventListener('keydown', (e) => {
    if (e.key === 'h' || e.key === 'H') hudOn = !hudOn;
    else if (e.key === 'm' || e.key === 'M') toggleMute();
    else if (e.key === 'p' || e.key === 'P') document.getElementById('btnHide').click();
  });
  updateWingBtn(); updateMusicBtn();
  if (!MANUAL && qs.get('ui') !== '0') panel.classList.add('show'); else panel.style.display = 'none';
}

// ---------- verification API
window.__renderAt = async (t, warm = 3) => {
  running = false;
  for (let i = warm; i >= 0; i--) {
    const tt = t - i / 60; clock.t = tt;
    renderer.info.reset();
    applyFrame(tt, i === warm ? 0 : 1 / 60, true);
    post.render(scene, camera, tt, pose.open, bugScene, bugCam);
  }
  return true;
};
// capture from a chosen angle (coordinates relative to the current camera, m): check canopy, close-ups
window.__shotRel = (dpos, dtarget, fov = 56) => {
  const c0 = camera.position.clone(); camera.position.add(new THREE.Vector3(...dpos)); camera.up.set(0, 1, 0); camera.lookAt(c0.clone().add(new THREE.Vector3(...dtarget)));
  camera.fov = fov; camera.updateProjectionMatrix(); camera.updateMatrixWorld(); U.uCamPos.value.copy(camera.position); sky.position.copy(camera.position);
  bug.root.visible = false; renderer.info.reset(); post.render(scene, camera, clock.t, pose.open, bugScene, bugCam); bug.root.visible = true; return true;
};
// offline audio measurement; plus the water-level curve when flying over the next stream (1/30 s samples from the bug's own pose)
window.__audioTest = async () => {
  const am = await import('./ambient.js'), T = F.nextTime('stream', 20), P = {}, curve = [];
  for (let k = 0; k <= 24 * 30; k++) { F.pose(T - 6 + k / 30, P); const wl = am.waterLevels(F, P.bug[0], P.bug[2]); curve.push({ t: k / 30, level: wl.flow + wl.lake * am.LAKE_LEVEL / am.STREAM_LEVEL }); }
  return (await import('./audio.js')).audioTest({ waterCurve: curve });
};
window.__jumpTo = (kind) => { const t = F.nextTime(kind, clock.t); clock.t = t; return t; };
window.__nextTime = (kind, t) => F.nextTime(kind, t === undefined ? clock.t : t);
window.__setCamera = ({ pos, target, fov }) => { if (pos) camera.position.set(...pos); if (target) camera.lookAt(...target); if (fov) { camera.fov = fov; camera.updateProjectionMatrix(); } };
// minimum clearance along the flight path [t0, t1]: ladybug and camera against EVERY trunk (regenerated independently of loaded chunks) and the ground
window.__pathClearance = (t0, t1, dt = 0.05) => {
  const cache = new Map(), P = {}; let md = 1e9, mc = 1e9, mg = 1e9, mcg = 1e9, at = 0, atc = 0, n = 0;
  const trees = (x, z) => { const out = []; const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK); for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) out.push(...chunkTrees(F, cx + i, cz + k, cache).trees); return out; };
  for (let t = t0; t <= t1; t += dt) {
    F.pose(t, P); n++;
    for (const [p, isCam] of [[P.bug, 0], [P.cam, 1]]) {
      for (const tr of trees(p[0], p[2])) { const d = treeClearance(tr, p); if (isCam) { if (d < mc) { mc = d; atc = t; } } else if (d < md) { md = d; at = t; } }
      for (const sh of F.shrinesNear(P.s - 30, P.s + 30, shTmp)) { const d = shrineClearance(F, sh, p); if (isCam) { if (d < mc) { mc = d; atc = t; } } else if (d < md) { md = d; at = t; } }
      const g = p[1] - F.groundEff(p[0], p[2]); if (isCam) mcg = Math.min(mcg, g); else mg = Math.min(mg, g);
    }
  }
  return { samples: n, bugMinTrunk: +md.toFixed(3), atT: +at.toFixed(2), camMinTrunk: +mc.toFixed(3), camAtT: +atc.toFixed(2), bugMinGround: +mg.toFixed(2), camMinGround: +mcg.toFixed(2) };
};
window.__biomeSchedule = (t0, t1) => { F.ensureEvents(F.sAt(t1)); return F.events.filter((e) => e.s >= F.sAt(t0) && e.s <= F.sAt(t1)).map((e) => ({ type: e.type, t: +F.tAtS(e.s).toFixed(1), s: Math.round(e.s) })); };
window.__check = () => {
  const info = renderer.info;
  return {
    errors: errors.slice(), overlaps: [], fuzz: [],
    clearance: { bugTrunkNow: +run.curBug.toFixed(2), camTrunkNow: +run.curCam.toFixed(2), bugTrunkMin: +run.minBugTrunk.toFixed(2), camTrunkMin: +run.minCamTrunk.toFixed(2), bugGroundMin: +run.minBugGround.toFixed(2), camGroundMin: +run.minCamGround.toFixed(2) },
    chunks: { live: world.liveCount(), pending: world.pending, slots: world.slots.length, generated: world.stats.generated, released: world.stats.released, lastGenMs: +world.stats.genMs.toFixed(1), maxGenMs: +world.stats.maxGenMs.toFixed(1), maxSliceMs: +world.stats.maxSliceMs.toFixed(1), maxSliceAt: world.stats.maxSliceAt, atlasMs: +(world.stats.atlasMs || 0).toFixed(1), atlasFirstMs: +(world.stats.atlasFirstMs || 0).toFixed(1), atlasMeanMs: +((world.stats.atlasSum || 0) / Math.max(1, (world.stats.atlasN || 1) - 1)).toFixed(2), atlasN: world.stats.atlasN || 0, staticMs: +(world.stats.staticMs || 0).toFixed(1), water: water.items.size, waterBuilt: water.built, waterDisposed: water.disposed, shrines: shrines.items.size, shrinesBuilt: shrines.built, shrinesDisposed: shrines.disposed, events: F.events.length },
    memory: { geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs ? info.programs.length : 0, jsHeapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null },
    info: { seed: seedStr, t: +clock.t.toFixed(2), s: +pose.s.toFixed(1), biome: F.biomeAtS(pose.s), speed: +pose.v.toFixed(2), q, msaa: QQ.msaa, draw: info.render.calls, tris: info.render.triangles, origin: origin.slice(), rebases: run.rebases, bankDeg: +(pose.bank * 57.3).toFixed(1), bugTris: bug.tris, url: location.search, creatures: creatures ? creatures.stats() : null, audio: audio ? audio.stats() : null },
  };
};

// ---------- startup
window.addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => { if (audio && audio.ctx) { if (document.hidden) audio.ctx.suspend(); else if (!muted) audio.ctx.resume(); } });
(async () => {
  try {
    resize();
    const view = qs.get('view'); if (BUGVIEW) clock.t = BUG_T0; else if (view) clock.t = F.nextTime(view, clock.t);
    await build();
    buildUI();
    if (MANUAL) { await window.__renderAt(clock.t, 1); document.getElementById('load').remove(); }
    else { clock.last = performance.now(); requestAnimationFrame(frame); setInterval(autoQuality, 1500); document.getElementById('load').style.opacity = 0; setTimeout(() => document.getElementById('load').remove(), 800); }
    window.__ready = true;
  } catch (e) { window.__err = String(e && e.stack || e); showErr(window.__err); report('init', e); }
})();
