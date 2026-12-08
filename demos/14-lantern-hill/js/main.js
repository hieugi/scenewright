// Lantern Hill: bootstrap, frame loop, HUD, check API and page lifecycle (scenewright-director conventions.md).
// Modules follow the contract in SCENE-BRIEF.md §3b: create(ctx) -> { update(dt, t), check(), dispose() }.
import { createLoading } from './loading.js';
import * as THREE from 'three';
import { buildLayout, hashSeed, mulberry32 } from './layout.js';
import * as paint from './paint.js';

const params = new URLSearchParams(location.search);
const num = (k, d) => (params.has(k) && params.get(k) !== '' && !Number.isNaN(+params.get(k)) ? +params.get(k) : d);
const flag = (k) => params.has(k) && params.get(k) !== '0';

const errors = [];
const logError = (where, e) => {
  const msg = `${where}: ${e && e.message ? e.message : e}`;
  if (errors.length < 50) errors.push(msg);
  console.error(msg, e);
};
window.addEventListener('error', (e) => logError('window', e.error || e.message));
window.addEventListener('unhandledrejection', (e) => logError('promise', e.reason));

// ---- events ------------------------------------------------------------------------------------
function makeEvents() {
  const map = new Map();
  return {
    on(name, fn) { if (!map.has(name)) map.set(name, new Set()); map.get(name).add(fn); return () => map.get(name).delete(fn); },
    off(name, fn) { map.get(name)?.delete(fn); },
    emit(name, data) { for (const fn of map.get(name) || []) { try { fn(data); } catch (e) { logError(`event ${name}`, e); } } },
  };
}

// ---- renderer and quality ----------------------------------------------------------------------
const container = document.getElementById('app');
const canvas = document.createElement('canvas');
container.appendChild(canvas);
let webglContexts = 0;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: flag('manual') });
webglContexts++;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.info.autoReset = false;

const gl = renderer.getContext();
let gpuName = '';
try { const ext = gl.getExtension('WEBGL_debug_renderer_info'); gpuName = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ''; } catch { /* not available */ }

const TIERS = {
  low: { tier: 'low', dpr: 1, shadowSize: 1024, msaa: 0, grassDensity: 0.5, postScale: 0.75, fireflies: 24 },
  med: { tier: 'med', dpr: 1.25, shadowSize: 2048, msaa: 4, grassDensity: 1, postScale: 1, fireflies: 48 },
  high: { tier: 'high', dpr: 2, shadowSize: 2048, msaa: 4, grassDensity: 1.4, postScale: 1, fireflies: 64 },
};
let qName = params.get('q') || 'auto';
let qLocked = qName !== 'auto';
if (!TIERS[qName]) { qName = /intel|uhd|iris|swiftshader|llvmpipe|mali|adreno/i.test(gpuName) ? 'low' : 'med'; }
const quality = { ...TIERS[qName], locked: qLocked };
for (const kv of (params.get('qset') || '').split(',').filter(Boolean)) {
  const [k, v] = kv.split(':'); if (k in quality) quality[k] = Number.isNaN(+v) ? v : +v;
}

// ---- scene, camera, ctx ------------------------------------------------------------------------
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 200);
camera.position.set(0, 22, 34);
camera.lookAt(0, 1.5, 0);

const seed = params.get('seed') || 'lantern-hill';
const layout = buildLayout(seed);
const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || flag('reducedmotion');

const ctx = {
  THREE, renderer, scene, camera, params, seed,
  rng: mulberry32(hashSeed(seed + ':runtime')),
  quality, events: makeEvents(), layout, paint,
  time: { t: 0, dt: 0, night: 0 },
  state: { cat: { x: layout.spawn.x, y: layout.groundY(layout.spawn.x, layout.spawn.z), z: layout.spawn.z, vx: 0, vy: 0, vz: 0, heading: layout.spawn.heading, speed: 0, grounded: true, action: 'idle', landImpact: 0 }, lit: new Set(), fish: new Set(), allLit: false, started: false, paused: false },
  modules: {}, post: null, reducedMotion,
  cameraOverride: null,       // set by __setCamera; the camera module must honour it
  logError,
  markSceneRendered() { sceneInfo = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }; },
};
window.__ctx = ctx;

// ---- modules -----------------------------------------------------------------------------------
const ORDER = ['world', 'lights', 'cat', 'game', 'camera', 'post', 'audio', 'ui'];
const FILES = { world: './world.js', lights: './lights.js', cat: './cat.js', game: './game.js', camera: './camera.js', post: './post.js', audio: './audio.js', ui: './ui.js' };
const live = [];        // { name, inst, fails }
const missing = [];

async function loadModules(onProgress) {
  for (let i = 0; i < ORDER.length; i++) {
    const name = ORDER[i];
    if (onProgress) await onProgress(i, ORDER.length);
    let mod;
    try { mod = await import(FILES[name]); } catch (e) {
      // a module that is not written yet is reported, not fatal (parallel builders)
      if (/Failed to fetch|Cannot find|404|Importing a module script failed/i.test(String(e && e.message))) { missing.push(name); console.warn(`module ${name} missing (${FILES[name]})`); continue; }
      logError(`import ${name}`, e); continue;
    }
    try {
      const inst = (await mod.create(ctx)) || {};
      ctx.modules[name] = inst;
      live.push({ name, inst, fails: 0 });
    } catch (e) { logError(`create ${name}`, e); }
  }
}

// ---- HUD ---------------------------------------------------------------------------------------
const hud = document.getElementById('hud');
let hudOn = flag('hud');
hud.style.display = hudOn ? 'block' : 'none';
window.addEventListener('keydown', (e) => { if (e.key === 'h' || e.key === 'H') { hudOn = !hudOn; hud.style.display = hudOn ? 'block' : 'none'; } });
const frameTimes = [];
let hitches = 0, longest = 0, sceneInfo = { calls: 0, triangles: 0 };
function updateHud(ms) {
  const now = performance.now();
  frameTimes.push([now, ms]);
  while (frameTimes.length && now - frameTimes[0][0] > 4000) frameTimes.shift();
  if (ready && ms > 100) hitches++;
  if (ready) longest = Math.max(longest, ms);
  if (!hudOn || (frameCount % 15)) return;
  const arr = frameTimes.map((f) => f[1]).sort((a, b) => a - b);
  const avg = arr.length / Math.max(0.001, (now - frameTimes[0][0]) / 1000);
  const p95 = arr[Math.floor(arr.length * 0.95)] || 0;
  const s = renderer.getDrawingBufferSize(new THREE.Vector2());
  hud.textContent = `${avg.toFixed(1)} fps  p95 ${p95.toFixed(1)} ms  max ${longest.toFixed(0)} ms  hitches ${hitches}\n` +
    `${s.x}x${s.y} (css ${innerWidth}x${innerHeight})  q=${quality.tier}${quality.locked ? ' locked' : ' auto'}\n` +
    `calls ${sceneInfo.calls}  tris ${(sceneInfo.triangles / 1000).toFixed(0)}k  programs ${renderer.info.programs?.length ?? '?'}\n` +
    `night ${ctx.time.night.toFixed(2)}  lit ${ctx.state.lit.size}/${layout.lanterns.length}  fish ${ctx.state.fish.size}/${layout.fish.length}\n${gpuName}`;
}

// ---- resize ------------------------------------------------------------------------------------
function resize() {
  const sizeParam = params.get('size');
  let w = container.clientWidth || innerWidth, h = container.clientHeight || innerHeight;
  if (sizeParam && /^\d+x\d+$/.test(sizeParam)) { [w, h] = sizeParam.split('x').map(Number); }
  const dpr = Math.min(window.devicePixelRatio || 1, quality.dpr);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, !sizeParam);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  ctx.events.emit('resize', { w, h, dpr });
}
window.addEventListener('resize', resize);

// ---- frame loop --------------------------------------------------------------------------------
let ready = false, frameCount = 0, framesRendered = 0, last = performance.now(), simT = 0;
let paused = false, hidden = document.hidden, offscreen = false, contextLost = false, contextRestores = 0;
const manual = flag('manual');
const hz = num('hz', 0);           // test hook: drive the update at this rate with fixed steps
let programsAtReady = 0;

function step(dt) {
  ctx.time.dt = dt;
  ctx.time.t = simT += dt;
  for (const m of live) {
    if (!m.inst.update || m.fails > 5) continue;
    try { m.inst.update(dt, simT); } catch (e) { m.fails++; logError(`update ${m.name}`, e); if (m.fails > 5) console.warn(`module ${m.name} disabled after repeated errors`); }
  }
}
function render() {
  if (contextLost) return;
  renderer.info.reset();
  if (ctx.post && ctx.post.render) {
    try { ctx.post.render(); } catch (e) { logError('post', e); renderer.render(scene, camera); ctx.markSceneRendered(); }
  } else { renderer.render(scene, camera); ctx.markSceneRendered(); }
  framesRendered++;
}
function frame(now) {
  requestAnimationFrame(frame);
  const ms = now - last; last = now;
  if (manual || paused || hidden || offscreen || contextLost) return;
  let dt = Math.min(0.05, Math.max(0, ms / 1000));
  if (hz > 0) { const sub = Math.max(1, Math.round(hz * dt)); for (let i = 0; i < sub; i++) step(1 / hz); }
  else step(dt);
  render();
  frameCount++;
  updateHud(ms);
}

// deterministic frames for the test tools: simulate with fixed steps up to t, then draw
window.__renderAt = async (t, warm = 3) => {
  const target = Math.max(0, +t || 0);
  while (simT < target - 1e-6) step(Math.min(1 / 60, target - simT));
  for (let i = 0; i < warm; i++) { step(0); render(); }
  render();
  return true;
};

// ---- lifecycle ---------------------------------------------------------------------------------
document.addEventListener('visibilitychange', () => { hidden = document.hidden; last = performance.now(); ctx.events.emit('visibility', { hidden }); });
if ('IntersectionObserver' in window) {
  new IntersectionObserver((ents) => { offscreen = !ents[0].isIntersecting; last = performance.now(); }).observe(canvas);
}
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); contextLost = true; ctx.events.emit('context:lost'); });
canvas.addEventListener('webglcontextrestored', () => { contextLost = false; contextRestores++; ctx.events.emit('context:restored'); last = performance.now(); render(); });

// ---- test hooks --------------------------------------------------------------------------------
// accepts { x, y, z } objects or [x, y, z] arrays (scripts/screen-lock.mjs sends arrays)
const asXYZ = (v, d) => (Array.isArray(v) ? { x: v[0], y: v[1], z: v[2] } : v ? { x: v.x, y: v.y, z: v.z } : d);
window.__setCamera = ({ pos: pos0, target: target0, fov } = {}) => {
  const pos = asXYZ(pos0, null), target = asXYZ(target0, { x: 0, y: 1, z: 0 });
  ctx.cameraOverride = pos ? { pos, target, fov } : null;
  if (ctx.cameraOverride) {
    camera.position.set(pos.x, pos.y, pos.z);
    const tg = ctx.cameraOverride.target; camera.lookAt(tg.x, tg.y, tg.z);
    if (fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }
};
window.__setView = (name) => { ctx.events.emit('view', { name }); };

const v3 = new THREE.Vector3();
function inView(x, y, z) {
  v3.set(x, y, z).project(camera);
  return v3.z < 1 && Math.abs(v3.x) <= 1 && Math.abs(v3.y) <= 1;
}
ctx.inView = inView;

window.__check = () => {
  const invariants = [];
  const info = { framesRendered, frameCount, simT: +simT.toFixed(3), hitches, longestMs: +longest.toFixed(1), quality: quality.tier, missingModules: missing, contextRestores, reducedMotion, paused: paused || hidden || offscreen };
  const v = layout.validate();
  invariants.push({ name: 'webglContexts', ok: webglContexts === 1, value: webglContexts });
  invariants.push({ name: 'housesOnPath', ok: v.housesOnPath.length === 0, value: v.housesOnPath.length });
  invariants.push({ name: 'layoutOverlaps', ok: v.overlaps.length === 0, value: v.overlaps.length });
  const programs = renderer.info.programs?.length ?? 0;
  info.render = { calls: sceneInfo.calls, triangles: sceneInfo.triangles, programs, programsAtReady };
  const out = { errors: errors.slice(), overlaps: v.overlaps, fuzz: [], info };
  for (const m of live) {
    if (!m.inst.check) continue;
    try {
      const r = m.inst.check() || {};
      for (const iv of r.invariants || []) invariants.push({ ...iv, module: m.name });
      if (r.info) info[m.name] = r.info;
      if (r.light) out.light = r.light;
      if (r.gameplay) out.gameplay = r.gameplay;
      if (r.fuzz) out.fuzz.push(...r.fuzz);
    } catch (e) { logError(`check ${m.name}`, e); }
  }
  // in-view report for every named thing (verify-gates.md §12)
  info.inView = {
    lanterns: layout.lanterns.filter((l) => inView(l.x, l.y + 1.2, l.z)).map((l) => l.id),
    fish: layout.fish.filter((f) => inView(f.x, f.y + 0.1, f.z)).map((f) => f.id),
    church: inView(layout.houses[0].x, layout.terrain.height(layout.houses[0].x, layout.houses[0].z) + 3, layout.houses[0].z),
    bridge: inView(layout.bridge.x, layout.bridge.deckY, layout.bridge.z),
  };
  info.invariants = invariants;
  return out;
};
window.__ready = false;

// ---- start card --------------------------------------------------------------------------------
const card = document.getElementById('start');
function startGame() {
  if (ctx.state.started) return;
  ctx.state.started = true;
  card.classList.add('gone');
  // the hidden Start button must not keep the focus: input.js ignores Space on a focused button, so hops never fired
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  ctx.events.emit('game:start');
}
document.getElementById('startBtn').addEventListener('click', startGame);
// the Start button stays disabled until the village is built (loading.js); __start (tools, keys) waits for it too
const loading = createLoading(document.getElementById('load'), [document.getElementById('startBtn')]);
window.__start = () => { if (ready) startGame(); };

// ---- boot --------------------------------------------------------------------------------------
(async () => {
  await loading.step(0.03, 'Building the village');
  resize();
  await loadModules((i, n) => loading.step(0.03 + 0.82 * (i / n), 'Building the village'));
  await loading.step(0.88, 'Preparing the paint');
  resize();
  // three r170 keys programs by output colour space: compiling against the screen warms variants that are never drawn
  // when a post module renders the scene into its own target (post.js warms its own path), so only compile without post
  if (!ctx.post) { try { renderer.compile(scene, camera); } catch (e) { logError('compile', e); } }
  if (manual || flag('autostart') || params.has('reel')) startGame();
  await window.__renderAt(0, 1);
  programsAtReady = renderer.info.programs?.length ?? 0;
  ready = true;
  window.__ready = true;
  loading.done();
  ctx.events.emit('ready');
  last = performance.now();
  requestAnimationFrame(frame);
})().catch((e) => { logError('boot', e); loading.fail(e && e.message ? e.message : String(e)); });
