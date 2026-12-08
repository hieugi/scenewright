// Spiral Plaza: boot, renderer, frame loop, post pass, HUD, time slider and the check API
// (scenewright-director references/conventions.md). The scene renders into a linear HalfFloat target (MSAA from the
// medium tier up), then one pass applies exposure, ACES filmic tone mapping, sRGB encoding and a 1/255 dither.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createLoading } from './loading.js';
import { U, PLAZA_HALF, groundY } from './common.js';
import { createSky, stateAt, skyRampSamples, SUNSET_T } from './sky.js';
import { createSpire } from './spire.js';
import { createGround } from './plaza.js';
import { createAvenues } from './avenues.js';

const qs = new URLSearchParams(location.search);
const flag = (k) => qs.has(k) && qs.get(k) !== '0';
const errors = [];
const logError = (where, e) => { const m = `${where}: ${e && e.message ? e.message : e}`; if (errors.length < 50) errors.push(m); console.error(m); };
window.addEventListener('error', (e) => logError('window', e.error || e.message));

// ---- quality tiers: the same world, higher tiers only add ---------------------------------------------------------
const TIERS = {
  low: { dpr: 1.0, msaa: 0, shadow: 1024, marchSteps: 72, spireShadowSteps: 0, tileSize: 256 },
  med: { dpr: 1.25, msaa: 4, shadow: 2048, marchSteps: 96, spireShadowSteps: 14, tileSize: 512 },
  high: { dpr: 1.5, msaa: 4, shadow: 2048, marchSteps: 128, spireShadowSteps: 20, tileSize: 512 },
  ultra: { dpr: 2.0, msaa: 4, shadow: 4096, marchSteps: 160, spireShadowSteps: 28, tileSize: 1024 },
};
const qParam = qs.get('q') || 'auto';
const tierName = TIERS[qParam] ? qParam : (matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600 ? 'low' : 'med');
const quality = { ...TIERS[tierName], tier: tierName, locked: qParam !== 'auto' };
for (const kv of (qs.get('qset') || '').split(',').filter(Boolean)) {
  const [k, v] = kv.split(':'); if (k in quality && v !== undefined) quality[k] = Number(v);
}

const opts = {
  manual: flag('manual'), check: flag('check'), clay: flag('clay'), hud: flag('hud'), noUi: qs.get('hud') === '0',
  hex: qs.get('hex') !== '0', space: qs.get('mix') === 'rgb' ? 'rgb' : 'oklch', lodMode: qs.get('lod') === 'm' ? 'm' : 'px',
  diag: qs.get('diag') === 'march', diagBreak: qs.get('diagbreak') || '', tod: Math.min(Math.max(parseFloat(qs.get('t') ?? '0.2') || 0, 0), 1),
  view: qs.get('view') || 'hero', orbit: qs.has('orbit') ? flag('orbit') : !matchMedia('(prefers-reduced-motion: reduce)').matches,
};
if (qs.has('t') && qs.get('t') === '0') opts.tod = 0;
window.__ready = false;

// ---- renderer, scene, camera -------------------------------------------------------------------------------------
const app = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: opts.manual });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.dpr));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // the post pass encodes sRGB itself
app.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.3, 7000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.minDistance = 5; controls.maxDistance = 260;
controls.maxPolarAngle = 1.53; controls.target.set(0, 8, 0);

const VIEWS = {
  // spire on the right third, side-lit by the low sun from the left; avenue A recedes on the left; ring lanterns flank
  // the plinth (the camera sits off the line through the two right-hand ring lanterns, so they read as two posts)
  hero: { pos: [-29, 4.4, 28.5], target: [-4, 8.6, -7.6] },
  grazing: { pos: [8.6, 1.7, 6.2], target: [0, 3.2, 0] },   // low across the paving toward the spire's foot
  close: { pos: [5.2, 10, 3.6], target: [0, 10.5, 0] },
  avenue: { pos: [1.5, 2.2, -42], target: [0, 4, -400] },
  // from the corner between the two closed sides: avenue A (-z) and avenue B (+x) fan out from the spire as a V
  high: { pos: [-62, 55, 62], target: [16, 0, -16] },
};
function setCamera({ pos, target, fov } = {}) {
  if (pos) camera.position.set(...pos);
  if (target) controls.target.set(...target);
  if (fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  camera.lookAt(controls.target);
  controls.update();
}
const setView = (name) => { const v = VIEWS[name]; if (!v) return false; setCamera(v); return true; };

// lights (colours carry the intensity; set from the time ramp every change)
const sun = new THREE.DirectionalLight(0xffffff, 1);
sun.castShadow = true;
sun.shadow.mapSize.set(quality.shadow, quality.shadow);
// tight frustum round the plaza and the first stretch of the avenues: the long low-sun shadows stay crisp
// (wide enough for the spire's ~90 m shadow at golden hour, which falls toward +z)
Object.assign(sun.shadow.camera, { left: -88, right: 88, top: 88, bottom: -88, near: 1, far: 600 });
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.06; sun.shadow.radius = 2;   // low sun on flat ground: acne without these
sun.shadow.camera.layers.enable(1);           // the spire's hidden shadow caster lives on layer 1
sun.target.position.set(8, 0, 4);
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1);
scene.add(hemi);

// ---- render targets and post pass ---------------------------------------------------------------------------------
const size = new THREE.Vector2();
const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: quality.msaa, depthBuffer: true });
const post = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
  uniforms: { tColor: { value: rt.texture }, uExposure: { value: 1 }, uClay: U.uClay },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform float uExposure;
vec3 rrtOdt(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 acesFilmic(vec3 c) {   // the fit three.js uses for ACESFilmicToneMapping
  const mat3 IN = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 OUT = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  return clamp(OUT * rrtOdt(IN * (c / 0.6)), 0.0, 1.0);
}
void main() {
  vec3 c = texture(tColor, vUv).rgb * uExposure;
  vec2 q = vUv - 0.5; c *= 1.0 - 0.22 * dot(q, q);
  c = acesFilmic(c);
  c = mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, 12.92 * c, step(c, vec3(0.0031308)));
  uvec2 pi = uvec2(gl_FragCoord.xy); uint h = pi.x * 1973u + pi.y * 9277u; h = (h ^ (h >> 13u)) * 1274126177u; h ^= h >> 16u;
  c += (float(h & 1023u) / 1023.0 - 0.5) / 255.0;
  gl_FragColor = vec4(c, 1.0);
}`, depthTest: false, depthWrite: false }));
post.frustumCulled = false;
const postScene = new THREE.Scene(); postScene.add(post);
const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

// ---- build ---------------------------------------------------------------------------------------------------------
let sky, spire, ground, avenues, tod = opts.tod, simT = 0, sceneInfo = { calls: 0, triangles: 0 }, programsAtReady = 0, gpuName = '';
const loading = createLoading(document.getElementById('load'), []);
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.getDrawingBufferSize(size);
  rt.setSize(size.x, size.y);
}
window.addEventListener('resize', () => { resize(); dirty = true; });

function setTod(x) {
  tod = Math.min(Math.max(x, 0), 1);
  const st = sky.apply(tod);
  sun.color.copy(U.uSunCol.value); sun.intensity = 1;
  sun.position.copy(sun.target.position).addScaledVector(U.uSunDir.value, 300);
  hemi.color.copy(U.uHemiSky.value); hemi.groundColor.copy(U.uHemiGround.value);
  post.material.uniforms.uExposure.value = st.exp;
  const s = document.getElementById('tod'); if (s && Math.abs(+s.value - tod) > 1e-4) s.value = String(tod);
  const lab = document.getElementById('todLabel'); if (lab) lab.textContent = st.name;
  dirty = true;
  return st;
}

// ---- frame loop ----------------------------------------------------------------------------------------------------
let autoOrbit = opts.orbit && !opts.manual, idleUntil = 0, dirty = true, lastNow = performance.now(), rafId = 0, contextLost = false;
const frameMs = [], frameAt = [];
let hitches = 0, longest = 0, framesRendered = 0;
const subsystems = { orbit: 0, lod: 0, hud: 0 };
function guard(name, fn) {
  if (subsystems[name] > 5) return;
  try { fn(); } catch (e) { subsystems[name]++; logError(name, e); if (subsystems[name] > 5) console.warn(`${name} disabled after repeated errors (see __check().errors)`); }
}
function step(dt) {
  simT += dt; U.uTime.value = simT;
  guard('orbit', () => {
    if (autoOrbit && performance.now() > idleUntil) {
      const a = dt * 2 * Math.PI / 300, t = controls.target, p = camera.position;
      const x = p.x - t.x, z = p.z - t.z, c = Math.cos(a), s = Math.sin(a);
      p.x = t.x + c * x - s * z; p.z = t.z + s * x + c * z;
    }
    controls.update();
  });
  guard('lod', () => { renderer.getDrawingBufferSize(size); avenues.update(camera, size.y); spire.setPixelAngle(camera, size.y); });
}
function render() {
  sky.dome.position.copy(camera.position);
  renderer.setRenderTarget(rt);
  renderer.render(scene, camera);
  sceneInfo = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
  renderer.setRenderTarget(null);
  renderer.render(postScene, postCam);
  framesRendered++;
  dirty = false;
}
function frame(now) {
  rafId = requestAnimationFrame(frame);
  const dt = Math.min(Math.max((now - lastNow) / 1000, 0), 0.05); const ms = now - lastNow; lastNow = now;
  if (!window.__ready || opts.manual || contextLost || document.hidden) return;
  frameMs.push(ms); frameAt.push(now);
  while (frameAt.length && now - frameAt[0] > 4000) { frameAt.shift(); frameMs.shift(); }
  if (ms > 100 && framesRendered > 10) hitches++;
  if (framesRendered > 10) longest = Math.max(longest, ms);
  step(dt);
  try { render(); } catch (e) { logError('render', e); }
  guard('hud', hud);
}
window.__renderAt = async (t, warm = 3) => {
  simT = t; U.uTime.value = t;
  for (let i = 0; i < warm; i++) { step(0); render(); await new Promise((r) => setTimeout(r, 0)); }
  step(0); render();
};

// ---- HUD -----------------------------------------------------------------------------------------------------------
const hudEl = document.getElementById('hud');
let hudOn = opts.hud, hudTick = 0;
if (hudOn) hudEl.style.display = 'block';
if (opts.noUi) document.body.classList.add('noui');      // ?hud=0: clean frame, no panel, no hint
function hud() {
  if (!hudOn || (hudTick++ % 15)) return;
  const arr = [...frameMs].sort((a, b) => a - b), span = frameAt.length > 1 ? (frameAt[frameAt.length - 1] - frameAt[0]) / 1000 : 1;
  const p95 = arr[Math.floor(arr.length * 0.95)] || 0;
  const lr = avenues.lodReport(camera, size.y);
  hudEl.textContent = `${(arr.length / Math.max(span, 1e-3)).toFixed(1)} fps  p95 ${p95.toFixed(1)} ms  max ${longest.toFixed(0)} ms  hitches ${hitches}\n` +
    `${size.x}x${size.y} internal / ${innerWidth}x${innerHeight} css  q ${quality.tier}${quality.locked ? ' (locked)' : ' (auto)'}  msaa ${quality.msaa}\n` +
    `calls ${sceneInfo.calls}  tris ${(sceneInfo.triangles / 1000).toFixed(0)} k  programs ${renderer.info.programs?.length ?? 0}\n` +
    `time ${tod.toFixed(3)} ${sky.state.name}  mix ${opts.space}  hex ${ground.hexActive()}\n` +
    `LOD ${lr.mode}: trees ${lr.counts.tree0}/${lr.counts.tree1} switch ${lr.treeSwitchM} m  lanterns ${lr.counts.lamp0}/${lr.counts.lamp1}\n` +
    `${gpuName}`;
}

// ---- UI: time slider, orbit, keys --------------------------------------------------------------------------------
function bindUI() {
  const s = document.getElementById('tod');
  s.value = String(tod);
  s.addEventListener('input', () => setTod(+s.value));
  const panel = document.getElementById('panel'), fold = document.getElementById('foldBtn');
  const setFold = (f) => { panel.classList.toggle('folded', f); fold.textContent = f ? '☼' : '–'; fold.setAttribute('aria-expanded', String(!f));
    fold.setAttribute('aria-label', f ? 'Show the time-of-day panel' : 'Hide the time-of-day panel'); };
  fold.addEventListener('click', () => { setFold(!panel.classList.contains('folded')); fold.blur(); });
  setFold(matchMedia('(max-width: 520px)').matches);
  const ob = document.getElementById('orbitBtn');
  const showOrbit = () => { ob.textContent = autoOrbit ? 'Orbit: on' : 'Orbit: off'; ob.setAttribute('aria-pressed', String(autoOrbit)); };
  ob.addEventListener('click', () => { autoOrbit = !autoOrbit; idleUntil = 0; showOrbit(); ob.blur(); });
  showOrbit();
  controls.addEventListener('start', () => { idleUntil = Infinity; });
  controls.addEventListener('end', () => { idleUntil = performance.now() + 8000; });
  window.addEventListener('keydown', (e) => {
    if (e.target && e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
    if (e.key === 'h' || e.key === 'H') { hudOn = !hudOn; hudEl.style.display = hudOn ? 'block' : 'none'; }
    else if (e.key === 'ArrowRight' || e.key === ']') { setTod(tod + 0.02); e.preventDefault(); }
    else if (e.key === 'ArrowLeft' || e.key === '[') { setTod(tod - 0.02); e.preventDefault(); }
    else if (e.key === ' ') { autoOrbit = !autoOrbit; idleUntil = 0; showOrbit(); e.preventDefault(); }
  });
}

// ---- check API -----------------------------------------------------------------------------------------------------
const diagRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.UnsignedByteType, depthBuffer: true });
function marchCounts(view, cam, w, h) {
  diagRT.setSize(w, h);
  const u = spire.uniforms, prevDiag = u.uDiag.value, prevLayers = cam.layers.mask, prevBg = scene.background;
  u.uDiag.value = 1; spire.setPixelAngle(cam, h);
  cam.layers.set(2);
  const cc = new THREE.Color(); renderer.getClearColor(cc); const ca = renderer.getClearAlpha();
  renderer.setClearColor(0x000000, 0); renderer.setRenderTarget(diagRT); renderer.clear(); renderer.render(scene, cam);
  const px = new Uint8Array(w * h * 4); renderer.readRenderTargetPixels(diagRT, 0, 0, w, h, px);
  renderer.setRenderTarget(null); renderer.setClearColor(cc, ca);
  cam.layers.mask = prevLayers; u.uDiag.value = prevDiag; scene.background = prevBg;
  renderer.getDrawingBufferSize(size); spire.setPixelAngle(camera, size.y);
  const names = ['nonFiniteDist', 'exhaustedNear', 'exhaustedHole', 'overshoot', 'nonFiniteShade'], m = { view, size: `${w}x${h}` };
  names.forEach((n, i) => { m[n] = 0; for (let j = 0; j < px.length; j += 4) if (px[j] >> i & 1) m[n]++; });
  let cover = 0, hits = 0; for (let j = 0; j < px.length; j += 4) { if (px[j + 3] > 0) cover++; if (px[j] & 32) hits++; }
  m.proxyPixels = cover; m.hitPixels = hits;
  return m;
}
function viewCamera(name) {
  const v = VIEWS[name], c = camera.clone();
  c.position.set(...v.pos); c.lookAt(new THREE.Vector3(...v.target)); c.updateMatrixWorld(true);
  return c;
}
function invariants() {
  const inv = [];
  // 2. spireMarchClean: hero, grazing, close
  const views = ['hero', 'grazing', 'close'].map((n) => marchCounts(n, viewCamera(n), 640, 360));
  const bad = views.reduce((s, m) => s + m.nonFiniteDist + m.overshoot + m.nonFiniteShade, 0);
  inv.push({ name: 'spireMarchClean', ok: bad === 0 && views.every((m) => m.hitPixels > 0), views, breakControl: opts.diagBreak || 'none' });
  // 3. twistCorrected
  const tw = spire.twistReport();
  const Lf = 0.5 * (tw.k * tw.rMax + Math.sqrt(tw.k * tw.k * tw.rMax * tw.rMax + 4));
  inv.push({ name: 'twistCorrected', ok: tw.divides && Math.abs(Lf - tw.L) < 1e-4 && tw.slopeCorrected <= 1.001 && tw.slopeUncorrected > 1.001, ...tw });
  // 4. skyRampEven
  const sr = skyRampSamples(opts.space), other = skyRampSamples(opts.space === 'rgb' ? 'oklch' : 'rgb');
  inv.push({ name: 'skyRampEven', ok: sr.monotone && sr.blendsOk, mix: opts.space, ...sr,
    comparison: { space: other.space, monotone: other.monotone, blendsFailing: other.blendsFailing, worstChromaRatio: other.worstChromaRatio, worstLightnessDip: other.worstLightnessDip } });
  // 5. lodByPixels
  renderer.getDrawingBufferSize(size);
  const lr = avenues.lodReport(camera, size.y);
  inv.push({ name: 'lodByPixels', ok: lr.mode === 'px' && Math.abs(lr.ratio - 0.5) <= 0.025, ...lr });
  // 6. hexOn
  inv.push({ name: 'hexOn', ok: ground.hexActive() === 'hex', active: ground.hexActive(), defaultHex: true, param: qs.get('hex') ?? '(default)' });
  // 7. lanternsByTime
  const probe = [0, 0.1, 0.2, 0.3, SUNSET_T - 0.005, SUNSET_T + 0.03, SUNSET_T + 0.08, 0.6, 0.8, 1].map((x) => {
    const on = stateAt(x, opts.space).lampOn;
    return { t: +x.toFixed(3), emitting: on > 0 ? avenues.lamps.length : 0, on: +on.toFixed(3) };
  });
  const pl = avenues.placement();
  const beforeOk = probe.filter((p) => p.t <= SUNSET_T).every((p) => p.emitting === 0);
  const afterOk = probe.filter((p) => p.t >= SUNSET_T + 0.08).every((p) => p.emitting === avenues.lamps.length && p.on >= 0.999);
  const nowOk = (U.uLampI.value > 0) === (tod > SUNSET_T);
  inv.push({ name: 'lanternsByTime', ok: beforeOk && afterOk && nowOk && pl.floating === 0 && pl.inTree === 0, sunsetT: SUNSET_T,
    lanterns: avenues.lamps.length, current: { t: +tod.toFixed(3), lampI: +U.uLampI.value.toFixed(3) }, probe, ...pl });
  // 8. noOverlaps
  const ov = avenues.overlaps({ plazaHalf: PLAZA_HALF, ringR: 4.4 });
  inv.push({ name: 'noOverlaps', ok: ov.length === 0, count: ov.length, trees: avenues.trees.length, lanterns: avenues.lamps.length, sample: ov.slice(0, 10) });
  return inv;
}
window.__check = () => {
  const info = { quality: quality.tier, locked: quality.locked, tod: +tod.toFixed(3), todName: sky?.state?.name, mix: opts.space,
    hex: ground?.hexActive(), lod: opts.lodMode, simT: +simT.toFixed(3), framesRendered, hitches, longestMs: +longest.toFixed(1), gpu: gpuName };
  info.render = { calls: sceneInfo.calls, triangles: sceneInfo.triangles, programs: renderer.info.programs?.length ?? 0, programsAtReady };
  const out = { errors: [...errors], overlaps: [], fuzz: [], info };
  if (!window.__ready) return out;
  try {
    if (opts.diag) { renderer.getDrawingBufferSize(size); info.march = marchCounts(opts.view, camera, size.x, size.y); info.march.break = opts.diagBreak || 'none'; }
    if (opts.check) {
      info.invariants = invariants();
      out.overlaps = avenues.overlaps({ plazaHalf: PLAZA_HALF, ringR: 4.4 });
    }
  } catch (e) { logError('check', e); out.errors = [...errors]; }
  return out;
};
window.__setView = (n) => { const ok = setView(n); dirty = true; if (opts.manual) render(); return ok; };
window.__setCamera = (c) => { setCamera(c); dirty = true; if (opts.manual) render(); };
window.__setTime = (x) => { setTod(x); if (opts.manual || !window.__ready) render(); return tod; };

// ---- context loss ----------------------------------------------------------------------------------------------------
renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); contextLost = true; logError('webgl', 'context lost'); });
renderer.domElement.addEventListener('webglcontextrestored', () => location.reload());
document.addEventListener('visibilitychange', () => { lastNow = performance.now(); });
// a still frame keeps up with view or time changes while paused (manual mode or reduced motion)
setInterval(() => { if (dirty && window.__ready && !contextLost && (opts.manual || document.hidden)) { try { step(0); render(); } catch (e) { logError('render', e); } } }, 250);

// ---- boot ----------------------------------------------------------------------------------------------------------
(async () => {
  await loading.step(0.03, 'Preparing');
  const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
  gpuName = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)).slice(0, 60) : '';
  resize();
  U.uClay.value = opts.clay ? 1 : 0;
  sky = createSky(scene, { space: opts.space });
  await loading.step(0.1, 'Baking the sandstone');
  ground = createGround(scene, { hex: opts.hex, quality });
  await loading.step(0.35, 'Raising the spire');
  spire = createSpire(scene, { quality, diag: false, diagBreak: opts.diagBreak });
  await loading.step(0.5, 'Planting the avenues');
  avenues = createAvenues(scene, { lodMode: opts.lodMode });
  scene.add(camera);
  window.__ctx = { scene, camera, renderer, THREE, controls, quality };
  if (!setView(opts.view)) setView('hero');
  setTod(tod);
  renderer.getDrawingBufferSize(size);
  avenues.update(camera, size.y, true); spire.setPixelAngle(camera, size.y);
  await loading.step(0.65, 'Compiling shaders');
  // every program before the first frame: both LOD levels are in the scene, glows and night-only terms are uniforms
  avenues.tree0.count = avenues.tree0.count || 1; avenues.lamp0.count = avenues.lamp0.count || 1;
  avenues.tree1.count = avenues.tree1.count || 1; avenues.lamp1.count = avenues.lamp1.count || 1;
  try { await renderer.compileAsync(scene, camera); } catch (e) { logError('compile', e); }
  avenues.update(camera, size.y, true);
  await loading.step(0.9, 'First frame');
  step(0); render();
  // the diagnostic pass compiles nothing new (same program, a uniform), but warm it once so a check does not hitch
  if (opts.check || opts.diag) marchCounts('warm', camera, 64, 36);
  bindUI();
  programsAtReady = renderer.info.programs?.length ?? 0;
  loading.done();
  // the start card must be gone from the first ready frame: hidden at once in manual mode (captures), otherwise removed
  // from layout when its fade ends, so nothing dims the scene once __ready is true
  const startCard = document.getElementById('start');
  startCard.classList.add('gone');
  if (opts.manual) startCard.style.display = 'none';
  else { startCard.addEventListener('transitionend', () => { startCard.style.display = 'none'; }, { once: true }); setTimeout(() => { startCard.style.display = 'none'; }, 900); }
  window.__ready = true;
  lastNow = performance.now();
  requestAnimationFrame(frame);
})().catch((e) => { logError('boot', e); loading.fail(e && e.message ? e.message : String(e)); });
export { groundY };
