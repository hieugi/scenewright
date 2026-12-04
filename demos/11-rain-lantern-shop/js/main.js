// Demo 11: rain at the lantern shop. Core module: renderer (one WebGL context), loop with dt, page lifecycle, ctx for the
// other modules, limited orbit camera with collision, night lights and sky, hand-written post chain, control panel,
// HUD and the page contract (scenewright-director conventions.md, runtime.md "Page lifecycle", verify.md §11).
// 100 % code. Other modules are loaded with dynamic import; the page runs with any subset of them present.
import * as THREE from 'three';

// ---------------------------------------------------------------- parameters
const P = new URLSearchParams(location.search);
const flag = (k, d = false) => (P.has(k) ? P.get(k) !== '0' && P.get(k) !== 'false' : d);
const MANUAL = flag('manual'), CLAY = flag('clay'), SKIP_INTRO = flag('skipIntro') || flag('skipintro');
const HZ = Math.max(0, Math.min(480, +P.get('hz') || 0));
const GOV = flag('gov', true) && !MANUAL && !HZ;
const QUAL = {
  low:  { msaa: 0, bloomLevels: 5, shadows: false, moonShadow: 0,    pointShadow: false, cloudOct: 3, points: 6, spills: 3 },
  med:  { msaa: 2, bloomLevels: 6, shadows: true,  moonShadow: 1024, pointShadow: false, cloudOct: 4, points: 7, spills: 4 },
  high: { msaa: 4, bloomLevels: 7, shadows: true,  moonShadow: 2048, pointShadow: true,  cloudOct: 5, points: 8, spills: 5 },
};
const qName = QUAL[P.get('q')] ? P.get('q') : 'med', Q = QUAL[qName];
const SEED = P.get('seed') || '11';
const DPR_CAP = P.has('dpr') ? Math.max(0.5, Math.min(3, +P.get('dpr') || 1)) : Math.min(window.devicePixelRatio || 1, 1.5);
const EXPOSURE = +P.get('exposure') || 1.0;
const BLOOM_T = +P.get('bloomT') || 1.0;     // scene-linear threshold under the lantern silk (~1.6): cores glow, lit walls (<= 0.4) stay under; round 3: 1.1 -> 1.0

function seedNumber(s) {
  if (/^\d+$/.test(s)) return (+s) >>> 0;
  let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0;
}
function mulberry32(a) {
  return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------------------------------------------------------------- errors, WebGL context count
const errors = [], warnings = [];
const err = (m) => { errors.push(String(m)); if (errors.length > 200) errors.shift(); };
const warn = (m) => { warnings.push(String(m)); console.warn('[core] ' + m); };
addEventListener('error', (e) => err(e.message || 'error'));
addEventListener('unhandledrejection', (e) => err('unhandled: ' + (e.reason?.message || e.reason)));

let webglContexts = 0;
const glCanvases = new WeakSet();
function countContexts(proto) {
  if (!proto?.getContext) return;
  const orig = proto.getContext;
  proto.getContext = function (type, ...rest) {
    const c = orig.call(this, type, ...rest);
    if (c && /webgl/i.test(String(type)) && !glCanvases.has(this)) { glCanvases.add(this); webglContexts++; }
    return c;
  };
}
countContexts(window.HTMLCanvasElement?.prototype);
countContexts(window.OffscreenCanvas?.prototype);

// ---------------------------------------------------------------- renderer
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // the composite pass tone maps and encodes sRGB itself
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = Q.shadows; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setClearColor(0x000000, 1);
renderer.info.autoReset = false;   // reset once per frame (frameBegin): passes inside onBeforeRender and module updates count too
const loseExt = renderer.getContext().getExtension('WEBGL_lose_context');   // kept: after a loss getExtension may return null

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.08, 700);
camera.position.set(5, 4.5, 20);

// ---------------------------------------------------------------- events, pointer, resolution registry
const listeners = new Map();
const events = {
  on(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); return () => listeners.get(type)?.delete(fn); },
  off(type, fn) { listeners.get(type)?.delete(fn); },
  emit(type, detail) { for (const fn of [...(listeners.get(type) || [])]) { try { fn(detail); } catch (e) { err(`event ${type}: ${e.message}`); console.error(e); } } },
};

const pointer = {
  ndc: new THREE.Vector2(0, 0), ray: new THREE.Raycaster(), down: false, clicked: false, inside: false,
  hit(objects) {
    if (!objects) return null;
    const list = Array.isArray(objects) ? objects : [objects];
    return this.ray.intersectObjects(list, true);   // all intersections, nearest first ([] when none)
  },
};

const bufSize = new THREE.Vector2(1, 1);
const resRegistry = [];   // { uniform, label, size?: () => [w, h] }
function registerResolution(uniform, label = 'uniform', size) {
  if (!uniform) return;
  if (!uniform.value || !uniform.value.isVector2) uniform.value = new THREE.Vector2();
  // size: omitted = main buffer pixels; a function () => [w, h]; { target: WebGLRenderTarget }; or { size: [w, h] }
  let fn = null;
  if (typeof size === 'function') fn = size;
  else if (size?.target) fn = () => [size.target.width, size.target.height];
  else if (Array.isArray(size?.size)) fn = () => size.size;
  const e = { uniform, label, size: fn }; resRegistry.push(e); applyRes(e);
}
function applyRes(e) {
  const s = e.size ? e.size() : null;
  if (s) e.uniform.value.set(s[0], s[1]); else e.uniform.value.copy(bufSize);
}
function resolutionMismatch() {
  let n = 0;
  for (const e of resRegistry) {
    const s = e.size ? e.size() : [bufSize.x, bufSize.y], v = e.uniform.value;
    if (!v || Math.abs(v.x - s[0]) > 0.5 || Math.abs(v.y - s[1]) > 0.5) n++;
  }
  return n;
}

// ---------------------------------------------------------------- materials (fallback when materials.js is missing)
const FALLBACK = {
  wallTurmeric: ['#d8aa3c', 0.9], plaster: ['#cfc4ab', 0.9], tileOld: ['#5a463a', 0.8], tileNew: ['#9c4f32', 0.75],
  tileGlazedGreen: ['#3d7a58', 0.35], ridgeMortar: ['#b8b0a0', 0.9], timberDark: ['#4f3320', 0.7], shutterTeal: ['#2f6f6a', 0.7],
  shutterGreen: ['#3b6b3a', 0.7], plankWood: ['#6b4a2e', 0.75], stonePaving: ['#3a3f46', 0.55], quayStone: ['#4a4d52', 0.7],
  brickGrey: ['#6a6a66', 0.85], fasciaRedGold: ['#8e2a20', 0.5], barkMoss: ['#3b3326', 0.95], silkLantern: ['#c63a2e', 0.8],
  lanternFrame: ['#2a1a10', 0.7], glassJar: ['#cfe4e0', 0.05], brass: ['#b08a3a', 0.35, 1], boatHull: ['#4a3a2c', 0.7],
  boatEye: ['#e8e0d0', 0.6], paper: ['#e8dcc0', 0.9], leafCutout: ['#2c4a22', 0.8], darkInterior: ['#1e1712', 0.9],
  farSilhouette: ['#0c1220', 1.0],
};
const fbCache = new Map(), warnedMat = new Set();
function fallbackMaterial(name, opts = {}) {
  const key = name + JSON.stringify(opts || {});
  if (fbCache.has(key)) return fbCache.get(key);
  const f = FALLBACK[name] || ['#808080', 0.8, 0];
  const m = new THREE.MeshStandardMaterial({ color: f[0], roughness: f[1], metalness: f[2] || 0 });
  if (name === 'silkLantern') { const c = opts.color ?? 0xc63a2e; m.color.set(c); m.emissive.set(c); m.emissiveIntensity = 3.0; m.side = THREE.DoubleSide; }
  if (name === 'glassJar') { m.transparent = true; m.opacity = 0.3; m.depthWrite = false; if (opts.tint != null) m.color.set(opts.tint); }
  if (name === 'boatHull' && opts.stripe != null) m.color.lerp(new THREE.Color(opts.stripe), 0.15);
  if (name === 'leafCutout' || name === 'paper') m.side = THREE.DoubleSide;
  m.name = 'fallback:' + name;
  fbCache.set(key, m); return m;
}
let matLib = null;
const materials = {
  get(name, opts) {
    if (matLib) {
      try { const m = matLib.get(name, opts); if (m && m.isMaterial) return m; }
      catch (e) { if (!warnedMat.has(name)) { warnedMat.add(name); warn(`materials.get('${name}') threw: ${e.message}; grey fallback used`); } }
    }
    if (matLib && !warnedMat.has(name)) { warnedMat.add(name); warn(`materials.get('${name}') unknown; grey fallback used`); }
    return fallbackMaterial(name, opts);
  },
  get library() { return matLib; },
};

// ---------------------------------------------------------------- ctx
const mq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const state = { rain: flag('rain', true), lightning: flag('lightning', true), sound: flag('sound', true), view: ['window', 'far'].includes(P.get('view')) ? P.get('view') : 'quay', entered: false };
const ctx = {
  THREE, renderer, scene, camera, rng: mulberry32(seedNumber(SEED)), q: qName, reduced: flag('reduced') || !!mq?.matches, seed: SEED,
  params: P, materials, events, registerResolution, pointer, layout: {},
  // extras (not in the contract, safe to ignore): shared state, overlay root, exposure convention, collider list
  state, overlay: document.getElementById('overlay'), clay: CLAY, colliders: [],
  light: { exposure: EXPOSURE, bloomThreshold: BLOOM_T, units: 'scene-linear, pre-exposed: lit wall ~0.1-0.4, lit window 0.5-1.0 (no glow), lantern core 2-5 (glows)' },
  time: 0,
  fx: { flash: 0, rain: 1 },   // shared levels written by fx: lightning.js writes flash (0..~1.6 envelope), rain.js writes rain
};
window.__ctx = ctx;   // debugging handle

// ---------------------------------------------------------------- night lights (scenewright-lighting rigs.md §5, stylized night)
const lin = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
const HEMI_I = 0.64;   // round 2: fill doubled (round 1 quay lumaP50 0.06: facades and river unreadable)
const hemi = new THREE.HemisphereLight(lin(0.16, 0.24, 0.42), lin(0.07, 0.05, 0.035), HEMI_I);   // cool sky, warm wet-stone bounce
const MOON_C = lin(0.62, 0.72, 1.0), RIM_C = lin(0.55, 0.68, 1.0), MOON_RAIN_C = lin(0.72, 0.74, 0.8);
const moon = new THREE.DirectionalLight(MOON_C, 0.32);   // moon through thin cloud, front-right: cool fill on the facades
// faint cool rim, high from behind-left of the quay view: picks out ridges, roof edges, gunwales and the quay lip
const rimMoon = new THREE.DirectionalLight(RIM_C, 0.26);
rimMoon.position.set(-26, 40, -34); rimMoon.target.position.set(0, 0, 0);
moon.position.set(22, 30, 26); moon.target.position.set(-2, 0, -5);
if (Q.moonShadow) {
  moon.castShadow = true; moon.shadow.mapSize.set(Q.moonShadow, Q.moonShadow);
  const sc = moon.shadow.camera; sc.left = -22; sc.right = 22; sc.top = 16; sc.bottom = -16; sc.near = 5; sc.far = 90;
  moon.shadow.bias = -0.0004; moon.shadow.normalBias = 0.03; moon.shadow.radius = 2;
}
const flashLight = new THREE.DirectionalLight(lin(0.72, 0.8, 1.0), 0);   // lightning sky flash, always present (no recompiles)
scene.add(hemi, moon, moon.target, rimMoon, rimMoon.target, flashLight, flashLight.target);
const pointLights = [];

function placePracticals() {
  const L = ctx.layout || {};
  const want = [];
  // eave lanterns: up to 4, spread evenly along the row (or fewer at q=low)
  let eaves = Array.isArray(L.eaves) && L.eaves.length ? L.eaves.map((v) => new THREE.Vector3(v.x, v.y, v.z)) : null;
  if (!eaves) eaves = [[-8.5, 2.9, -3.4], [-3.0, 2.9, -3.4], [1.5, 2.9, -3.4], [4.5, 2.9, -3.4]].map((a) => new THREE.Vector3(...a));
  // round 5: only the eaves of the row in view (contract row x -16..+6; town's eave list now runs far past it, which put
  // two of four eave lights 20-40 m off screen and none over the lantern shop)
  { const inRow = eaves.filter((v) => v.x > -16.5 && v.x < 7); if (inRow.length >= 2) eaves = inRow; }
  eaves.sort((a, b) => a.x - b.x);
  const nEave = Math.min(eaves.length, Q.points - 2);
  // round 4: the eave light nearest the street tree moves out under its crown, in front of the trunk, among the tree
  // lanterns (same light count): the crown underside, trunk front and hanging lanterns get a warm fill instead of reading
  // as one black mass; the facade behind it stays inside the light's reach (3-4 m)
  const T = L.tree?.isVector3 ? L.tree : new THREE.Vector3(-8, 0, -1.2);
  let treeIdx = -1, treeBest = 3.0;
  const picked = [];
  for (let i = 0; i < nEave; i++) picked.push(eaves[Math.floor((i + 0.5) * eaves.length / nEave)]);
  picked.forEach((e, i) => { const d = Math.abs(e.x - T.x); if (d < treeBest) { treeBest = d; treeIdx = i; } });
  picked.forEach((e, i) => {
    if (i === treeIdx) want.push({ pos: new THREE.Vector3(T.x + 0.5, 3.9, T.z + 0.7), color: lin(1.0, 0.6, 0.3), cd: 8.0, dist: 12, kind: 'tree' });
    else want.push({ pos: new THREE.Vector3(e.x, e.y - 0.35, e.z + 0.6), color: lin(1.0, 0.62, 0.32), cd: 5.5, dist: 14, kind: 'eave' });
  });
  // shop interior, behind the window
  const win = L.lanternShop?.window;
  const wc = win?.getCenter ? win.getCenter(new THREE.Vector3()) : new THREE.Vector3(-0.5, 1.5, -4.0);
  const fz = win?.max ? win.max.z : -3.9;
  want.push({ pos: new THREE.Vector3(wc.x, Math.max(2.0, wc.y + 0.6), fz - 1.6), color: lin(1.0, 0.72, 0.45), cd: 3.0, dist: 10, kind: 'interior' });
  // assembly-hall gate: round 3 the light moves down between the two door lanterns and out over the steps (3 -> 7 cd), so the
  // red doors and the steps get a warm pool and the gate reads as a second lit place on the right third
  // round 4: 7 -> 9 cd and 0.7 m further out and 0.3 m up, so the light meets the red-gold fascia boards (which face +z)
  // at an angle instead of grazing them from underneath
  // round 5: the light belongs to a drawn source: it moves into the left door lantern (the one toward the lantern shop,
  // 0.35 m in front of its silk), so the pool has a visible lantern and the gate's left half leads the eye back left
  const G = L.gate, gx = G?.center?.x ?? 11, gz = (G?.front ?? -5) + 1.8;
  const gl = (Array.isArray(L.lanterns) ? L.lanterns : []).filter((it) => it.group === 'gate' && it.pivot?.isVector3).sort((a, b) => a.pivot.x - b.pivot.x)[0];
  const gpos = gl ? new THREE.Vector3(gl.pivot.x + 0.15, gl.pivot.y - 0.4, gl.pivot.z + 0.35) : new THREE.Vector3(gx, 2.5, gz);
  want.push({ pos: gpos, color: lin(1.0, 0.56, 0.3), cd: 9.0, dist: 11, kind: 'gate' });
  // round 5: one focal point. The lantern shop's own lights (interior, eave lights over its front) +28 %, the gate -15 %;
  // every practical sits within 0.5 m of a drawn fixture (a lantern, window or door): a light further out is pulled
  // in along the fixture-to-light direction to 0.4 m, so each pool has a visible source
  const sx0 = L.lanternShop?.x0 ?? -3, sx1 = L.lanternShop?.x1 ?? 2;
  buildFixtures();
  for (const w of want) {
    if (w.kind === 'interior' || (w.kind === 'eave' && w.pos.x > sx0 - 0.3 && w.pos.x < sx1 + 0.3)) { w.cd *= FOCAL_GAIN; w.focal = true; }
    if (w.kind === 'gate') w.cd *= 0.85;
    w.snap = +snapToFixture(w.pos).d.toFixed(2);
  }
  for (const l of pointLights) { scene.remove(l); l.dispose?.(); }
  pointLights.length = 0;
  for (const w of want.slice(0, Q.points)) {
    const l = new THREE.PointLight(w.color, w.cd, w.dist, 2);
    l.position.copy(w.pos); l.userData.kind = w.kind; l.userData.base = w.cd; l.userData.snap = w.snap;
    if (Q.pointShadow && w.kind === 'eave' && !pointLights.some((p) => p.castShadow) && Math.abs(w.pos.x + 0.5) < 3.5) {
      l.castShadow = true; l.shadow.mapSize.set(512, 512); l.shadow.bias = -0.002; l.shadow.normalBias = 0.03; l.shadow.camera.near = 0.2;
    }
    scene.add(l); pointLights.push(l);
  }
  // round 4: cool sky rim on the gate. Overhead and a little behind the front roof slope, so the green glaze of both front
  // slopes catches a cool sheen toward the quay camera (the half vector of an overhead light and a low front view lines up
  // with a ~35 deg slope) and the ridge, curled ends and cap rolls read against the dark sky. Narrow cone, aimed past the
  // gate's front so the paving keeps its warm pool. One extra light at every quality.
  if (gateRim) scene.remove(gateRim, gateRim.target);
  const gr = (G?.ridgeY ?? 6.6) + 6, gcz = G?.center?.z ?? -6.8;
  gateRim = new THREE.SpotLight(lin(0.6, 0.74, 0.95), 30, 0, 24 * D2R, 0.8, 2);
  // round 5: a sky light, not a practical (kind 'sky', outside the fixture count): moved 0.6 m further back so it sits
  // on the mirror direction of the quay view ray off the front slopes (~65 deg up, behind the gate), where the glaze
  // would reflect the bright town-lit cloud bases. (A window-view role as a cool rim on the window frame was tried in
  // round 5 and reverted: no visible blue on the dark jamb, the frame went over the night level range.)
  gateRim.position.set(gx + 0.8, gr, gcz - 1.8); gateRim.target.position.set(gx, (G?.eaveY ?? 5) - 0.6, gcz + 0.6);
  gateRim.userData.kind = 'sky';
  gateRim.userData.quay = { pos: gateRim.position.clone(), tgt: gateRim.target.position.clone(), color: gateRim.color.clone(), cd: 30, angle: 24 * D2R, dist: 0, pen: 0.8 };
  scene.add(gateRim, gateRim.target);
  placeSpills();
}
let gateRim = null;
const FOCAL_GAIN = 1.28;

// round 5: drawn fixtures a light may stand for: lantern bodies (pivot down by the lantern's length), windows, doors
const fixtures = [];
function buildFixtures() {
  const L = ctx.layout || {};
  fixtures.length = 0;
  for (const it of (Array.isArray(L.lanterns) ? L.lanterns : [])) {
    if (!it?.pivot?.isVector3) continue;
    const a = it.pivot.clone(), b = a.clone(); b.y -= Math.max(0.2, it.length || 0.5);
    fixtures.push({ kind: 'lantern', a, b });
  }
  const boxes = [];
  for (const h of (Array.isArray(L.lightHints) ? L.lightHints : [])) if (h.kind === 'window' && h.box?.isBox3) boxes.push(['window', h.box]);
  if (L.lanternShop?.window?.isBox3) boxes.push(['window', L.lanternShop.window]);
  if (L.lanternShop?.door?.isBox3) boxes.push(['door', L.lanternShop.door]);
  if (L.gate?.center) {   // the hall door (town.js: x 10.2..11.8, sill 0.35, top 3.0, leaves 0.3 m behind the front)
    const gx = L.gate.center.x, gf = L.gate.front ?? -5;
    boxes.push(['door', new THREE.Box3(new THREE.Vector3(gx - 0.8, 0.35, gf - 0.34), new THREE.Vector3(gx + 0.8, 3.0, gf + 0.07))]);
  }
  const tv = L.interior?.tvShelf;   // the CRT screen is a source too (screens.js builds it on the shelf top, ~0.52 x 0.40 x 0.42 m)
  if (tv?.isVector3) boxes.push(['tv', new THREE.Box3(new THREE.Vector3(tv.x - 0.3, tv.y, tv.z - 0.3), new THREE.Vector3(tv.x + 0.3, tv.y + 0.42, tv.z + 0.3))]);
  for (const [kind, box] of boxes) fixtures.push({ kind, box });
}
const _fa = new THREE.Vector3(), _fb = new THREE.Vector3();
function nearestFixture(p, out) {
  let best = Infinity, kind = 'none';
  for (const f of fixtures) {
    if (f.box) f.box.clampPoint(p, _fa);
    else { _fb.subVectors(f.b, f.a); const t = Math.min(1, Math.max(0, _fa.subVectors(p, f.a).dot(_fb) / Math.max(_fb.lengthSq(), 1e-9))); _fa.copy(f.a).addScaledVector(_fb, t); }
    const d = _fa.distanceTo(p);
    if (d < best) { best = d; kind = f.kind; out?.copy(_fa); }
  }
  return { d: best, kind };
}
function snapToFixture(p) {
  const q = new THREE.Vector3(), n = nearestFixture(p, q);
  if (!Number.isFinite(n.d) || n.d <= 0.5) return n;
  const dir = p.clone().sub(q); if (dir.lengthSq() < 1e-9) dir.set(0, 0, 1);
  p.copy(q).addScaledVector(dir.normalize(), 0.4);
  return n;
}
function fixtureReport() {
  const rows = [];
  const all = [...pointLights.map((l) => [l.userData.kind, l]), ...spills.map((l, i) => [i === 0 ? 'spillFocal' : 'spill', l]), ...(gateRim ? [['sky', gateRim]] : [])];
  for (const [kind, l] of all) {
    if (!(l.intensity > 0)) continue;
    const n = nearestFixture(l.position);
    const sky = kind === 'sky';   // the gate rim stands for the sky (mirror direction off the glaze), not a fixture
    rows.push({ kind, d: +n.d.toFixed(2), was: l.userData.snap, fixture: n.kind, sky, cd: +l.intensity.toFixed(1), pos: l.position.toArray().map((v) => +v.toFixed(2)) });
  }
  return { lightsWithoutFixture: rows.filter((r) => !r.sky && !(r.d <= 0.5)).length, skyLights: rows.filter((r) => r.sky).length, fixtureDist: rows };
}

// round 3: light spilling out of the open shop fronts. A spot just inside each opening aims down and out over the paving,
// so every lit front throws a warm pool on the wet stone; from behind the facade plane it cannot light the front walls
// (no hot walls, no clipping). In the window view two of them (not the lantern shop's own) fade out mid-transition and
// come back as a cool night fill through the window and the blue spill of the TV: same light count, no recompiles.
const spills = [];
const SPILL_C = lin(1.0, 0.6, 0.3);
function placeSpills() {
  const L = ctx.layout || {};
  for (const l of spills) { scene.remove(l, l.target); l.dispose?.(); }
  spills.length = 0;
  const zF = L.lanternShop?.window?.max ? L.lanternShop.window.max.z - 0.1 : -3.95;
  const hints = Array.isArray(L.lightHints) ? L.lightHints : [];
  let xs = hints.filter((h) => h.kind === 'shopInterior' || (h.kind === 'interior' && h.open)).map((h) => h.pos.x);
  if (!xs.length) xs = [-0.5, -9, 4];
  const focal = L.lanternShop?.door ? L.lanternShop.door.getCenter(new THREE.Vector3()).x : -0.5;
  if (L.lanternShop?.door) xs = [focal, ...xs.filter((x) => Math.abs(x - focal) > 1.5)];
  xs.sort((a, b) => Math.abs(a - focal) - Math.abs(b - focal));
  for (const x of xs.slice(0, Q.spills)) {
    // at the opening plane (walls facing +z get dotNL ~ 0) and aimed well out, so the cone misses the interior floor
    // round 4: softer pools: penumbra 0.85 -> 1 (the falloff spans the whole cone, no visible rim), cone 42 -> 50 deg so
    // the soft pool keeps its size (the inner edge stays ~4 deg outside the opening), 10 -> 11 cd for the energy the wider
    // falloff spreads; decay 2, range 9 -> 10 m (the range window also softens the far edge)
    // round 5: the lantern shop's spill x1.28 (focal), the neighbours' -15 %; each spill is checked against a drawn
    // fixture (door, window, stock lantern) and pulled to 0.4 m of it when further than 0.5 m (still aimed at the paving)
    const cd = x === focal ? 11 * FOCAL_GAIN : 11 * 0.85;
    const l = new THREE.SpotLight(SPILL_C, cd, 10, 50 * D2R, 1.0, 2);
    l.position.set(x, 2.3, zF + 0.05); l.target.position.set(x, 0, zF + 3.2);
    l.userData.snap = +snapToFixture(l.position).d.toFixed(2);
    l.userData.quay = { pos: l.position.clone(), tgt: l.target.position.clone(), color: SPILL_C.clone(), cd, angle: 50 * D2R, dist: 10, pen: 1.0 };
    scene.add(l, l.target); spills.push(l);
  }
  // window-view roles for spills[1] and spills[2]
  const win = L.lanternShop?.window, wc = win?.getCenter ? win.getCenter(new THREE.Vector3()) : new THREE.Vector3(-0.5, 1.5, -4.0);
  const fz = win?.max ? win.max.z : -3.95;
  const tvs = L.interior?.tvShelf, tv = tvs?.isVector3 ? tvs.clone() : new THREE.Vector3(-0.8, 1.2, -8.6);
  const roles = [
    // cool night fill from the window opening onto the counter, shelves and jars (the jars catch it as cool glints)
    { pos: new THREE.Vector3(wc.x - 0.7, wc.y + 1.0, fz - 0.15), tgt: new THREE.Vector3(wc.x + 0.5, 0.9, fz - 3.6), color: lin(0.42, 0.58, 1.0), cd: 4.0, angle: 70 * D2R, dist: 7 },
    { pos: tv.clone().add(new THREE.Vector3(0, 0.22, 0.32)), tgt: tv.clone().add(new THREE.Vector3(0.4, -1.1, 2.4)), color: lin(0.3, 0.48, 1.0), cd: 2.0, angle: 70 * D2R, dist: 4 },
  ];
  for (let i = 0; i < roles.length; i++) if (spills[i + 1]) spills[i + 1].userData.win = roles[i];
  for (const r of roles) snapToFixture(r.pos);
  // round 4: the lantern shop's own spill points out over the paving, behind the window camera; in the window view it
  // becomes a warm hanging-lantern pool on the counter (between the ledger and the bell), the focal point of that view
  const ct = L.interior?.counter?.top?.isVector3 ? L.interior.counter.top : new THREE.Vector3(wc.x, 1.0, fz - 1.8);
  const bell = L.interior?.bell?.isVector3 ? L.interior.bell : ct.clone().add(new THREE.Vector3(-0.6, 0, 0));
  const focus = ct.clone().lerp(bell, 0.3);
  if (spills[0]) spills[0].userData.win = { pos: focus.clone().add(new THREE.Vector3(0.15, 1.25, 0.25)), tgt: focus.clone(),
    color: lin(1.0, 0.66, 0.36), cd: 7.0, angle: 30 * D2R, dist: 4, pen: 0.65 };
  if (spills[0]) snapToFixture(spills[0].userData.win.pos);   // round 5: the pool comes from a hanging stock lantern
}
let viewMix = state.view === 'window' ? 1 : 0;
function applyViewLights() {
  // 0 = quay, 1 = window; during a transition it follows the eased camera blend
  // round 7: blend from the source view's mix to the target's (quay and far bank both count 0), so quay <-> far does not jump
  const mixOf = (n) => (n === 'window' ? 1 : 0);
  if (cam.trans) { const e = cam.trans.s * cam.trans.s * (3 - 2 * cam.trans.s), a = mixOf(cam.trans.fromView); viewMix = a + (mixOf(cam.trans.to) - a) * e; }
  else viewMix = mixOf(cam.view);
  for (const l of spills) {
    const w = l.userData.win, side = w && viewMix >= 0.5 ? w : l.userData.quay;
    const gain = w ? Math.abs(1 - 2 * viewMix) : 1;
    l.position.copy(side.pos); l.target.position.copy(side.tgt); l.color.copy(side.color);
    l.angle = side.angle; l.distance = side.dist; l.intensity = side.cd * gain; l.penumbra = side.pen ?? 0.85;
  }
  // window view: -0.3 EV so the lit interior keeps depth instead of one warm wash
  compU.uExposure.value = EXPOSURE * (1 - 0.19 * viewMix);
  // round 5: focal grade window on the lantern shop (quay view only): its projected front gets bloom x1.28, the rest
  // x0.88, and the vignette centre leans toward it; fades out with the window transition
  const F = ctx.layout?.lanternShop?.front;
  let on = 1 - viewMix;
  if (F?.isBox3 && on > 0) {
    let x0 = 1, x1 = 0, y0 = 1, y1 = 0, front = 0;
    for (let i = 0; i < 8; i++) {
      _fc.set(i & 1 ? F.max.x : F.min.x, i & 2 ? F.max.y : F.min.y, i & 4 ? F.max.z : F.min.z).project(camera);
      if (_fc.z < 1) front++;
      const u = _fc.x * 0.5 + 0.5, v = _fc.y * 0.5 + 0.5;
      x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
    }
    if (front < 8) on = 0;
    compU.uFocus.value.set((x0 + x1) / 2, (y0 + y1) / 2, Math.max(0.05, (x1 - x0) * 0.62), Math.max(0.05, (y1 - y0) * 0.62));
  } else on = 0;
  compU.uFocusOn.value = on;
}
const _fc = new THREE.Vector3();

// ---------------------------------------------------------------- night sky + fog (clouds lit from below by the town)
// values are scene-linear before the ACES toe (which crushes the darks): the horizon lands near #1d2a40, the zenith near #0a1224
// round 3: sky and clouds ~25 % darker (the sky was brighter than the town), a warm band low toward the town instead
const SKY = { zenith: lin(0.0083, 0.0128, 0.0255), horizon: lin(0.0158, 0.0233, 0.0413), glow: lin(0.05, 0.024, 0.009) };
// round 3 haze: exp^2 fog (distance separates the far hills from the row) times a ground-mist term that thickens toward
// y = 0 with a 5 m scale (the hills grade from misty feet to clearer tops instead of one flat cut-out). Colour: lit-rain
// teal, lighter than the darks so it lifts them; capped at 0.9 so far lanterns still read. Additive materials (shafts)
// fade toward black instead of adding fog colour (FOG_ADDITIVE, set in boot), so their volumes do not show as boxes.
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth; varying float vFogY;\n#endif';
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n vFogDepth = - mvPosition.z;\n vFogY = ((mvPosition.xyz - viewMatrix[3].xyz) * mat3(viewMatrix)).y;\n#endif';
THREE.ShaderChunk.fog_pars_fragment = '#ifdef USE_FOG\n uniform vec3 fogColor; varying float vFogDepth; varying float vFogY;\n #ifdef FOG_EXP2\n  uniform float fogDensity;\n #else\n  uniform float fogNear; uniform float fogFar;\n #endif\n#endif';
THREE.ShaderChunk.fog_fragment = /* glsl */`#ifdef USE_FOG
 #ifdef FOG_EXP2
  float fogMist = 0.62 + 0.75 * exp(-max(vFogY, 0.0) * 0.2);
  float fogFactor = min(0.9, 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth * fogMist));
 #else
  float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
 #endif
 #ifdef FOG_ADDITIVE
  gl_FragColor.rgb *= 1.0 - fogFactor;
 #else
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
 #endif
#endif`;
const FOG_C = lin(0.031, 0.045, 0.054), FOG_RAIN = 0.021, FOG_DRY = 0.013;
scene.fog = new THREE.FogExp2(FOG_C, state.rain ? FOG_RAIN : FOG_DRY);
const skyU = {
  uT: { value: 0 }, uRain: { value: state.rain ? 1 : 0 }, uFlash: { value: 0 }, uFlashDir: { value: new THREE.Vector3(0, 1, 0) },
  uZenith: { value: SKY.zenith }, uHorizon: { value: SKY.horizon }, uGlow: { value: SKY.glow }, uOct: { value: Q.cloudOct }, uClay: { value: CLAY ? 1 : 0 },
};
const skyMat = new THREE.ShaderMaterial({
  uniforms: skyU, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
  vertexShader: /* glsl */`
    varying vec3 vDir;
    void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vDir = wp.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * wp; }`,
  fragmentShader: /* glsl */`
    uniform float uT, uRain, uFlash, uOct, uClay; uniform vec3 uFlashDir, uZenith, uHorizon, uGlow;
    varying vec3 vDir;
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
    float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 6; i++) { if (float(i) >= uOct) break; s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return s; }
    void main() {
      vec3 d = normalize(vDir + 1e-5); float h = d.y, hc = max(h, 0.0);
      vec3 col = mix(uHorizon, uZenith, pow(smoothstep(-0.02, 0.6, h), 0.7));
      // town glow: the old town behind the row (-z) and the far bank (+z, toward -x) light the low sky
      float az = 0.55 + 0.45 * max(-d.z, 0.0) + 0.35 * max(d.z, 0.0) * max(-d.x, 0.0);
      float glowH = exp(-hc * 7.0);
      col += uGlow * glowH * az;
      float glowW = exp(-hc * 3.5);                                        // round 5: broad town glow up to ~25 deg over the row
      col += uGlow * glowW * az * az * 0.45;
      if (uClay < 0.5) {
        vec2 cp = d.xz / max(h + 0.08, 0.04) * 1.4 + vec2(uT * 0.010, uT * 0.0035);
        float n = fbm(cp);
        float cov = mix(0.46, 0.32, uRain);
        float dens = smoothstep(cov, cov + 0.32, n) * smoothstep(-0.03, 0.10, h);
        vec3 under = uGlow * (0.38 + 1.35 * glowH) * az;                  // lit from below by the town (warm, strongest low); round 3: -25 %
        float belly = smoothstep(cov, cov + 0.5, n);                       // thicker parts catch more glow: lumpy, not flat
        vec3 cloud = mix(uZenith * 1.5, uHorizon * 1.05, 1.0 - smoothstep(0.0, 0.5, h)) + under * (0.5 + 1.4 * belly);
        cloud += uGlow * glowW * az * az * 0.75 * belly;                     // round 5: warm cloud bases over the old town
        col = mix(col, cloud, dens * 0.92);
        float fa = max(dot(d, uFlashDir), 0.0);                            // lightning inside the clouds: lights the cloud bodies
        col += vec3(0.55, 0.62, 0.85) * uFlash * (pow(fa, 10.0) * 1.1 + 0.12) * (0.2 + 1.2 * dens * (0.4 + belly));
        col = mix(col, uHorizon * 1.1, uRain * 0.22 * (1.0 - hc));          // rain veil
      }
      // round 3: a warm band hugging the horizon toward the town (the old town behind the row lights the rain haze)
      col += uGlow * exp(-hc * 16.0) * az * az * 0.8;
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(450, 32, 16), skyMat);
sky.frustumCulled = false; sky.renderOrder = -1000; sky.userData.noClay = true; sky.name = 'sky';
sky.onBeforeRender = (r, s, cam) => { sky.position.copy(cam.position); sky.updateMatrixWorld(); };
scene.add(sky);

let flash = 0, lastFlash = 0, fogTarget = scene.fog.density;
events.on('lightning', (e = {}) => {
  const x = e.x ?? -40, z = e.z ?? 120, k = Math.max(0, Math.min(1.5, e.intensity ?? 1));
  skyU.uFlashDir.value.set(x - camera.position.x, 140, z - camera.position.z).normalize();
  flashLight.position.copy(skyU.uFlashDir.value).multiplyScalar(60); flashLight.target.position.set(0, 0, 0);
  if (!loaded.includes('lightning')) flash = Math.max(flash, ctx.reduced ? k * 0.35 : k);   // own envelope only without lightning.js
});
events.on('toggle', (e = {}) => {
  if (e.key === 'rain') { state.rain = !!e.value; fogTarget = state.rain ? FOG_RAIN : FOG_DRY; }
  if (e.key === 'lightning') state.lightning = !!e.value;
  if (e.key === 'sound') state.sound = !!e.value;
});

// ---------------------------------------------------------------- post chain (lighting-post.md §13, units-exposure.md §9)
const VS = /* glsl */`varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const SAFE = /* glsl */`
  vec3 safe3(vec3 c) { if (any(isnan(c)) || any(isinf(c))) return vec3(0.0); return min(max(c, 0.0), vec3(64.0)); }
  float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }`;
const fsGeo = new THREE.BufferGeometry();
fsGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
const fsMesh = new THREE.Mesh(fsGeo); fsMesh.frustumCulled = false;
const fsScene = new THREE.Scene(); fsScene.add(fsMesh);
const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const postMat = (fs, uniforms) => new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader: fs, depthTest: false, depthWrite: false });

// prefilter: full -> half, 4 taps at source-texel centres, NaN guard, Karis weights, soft threshold
const preMat = postMat(/* glsl */`
  uniform sampler2D tSrc; uniform vec2 uSrcTexel; uniform float uThreshold, uKnee; varying vec2 vUv; ${SAFE}
  vec3 tap(vec2 o, inout float ws) { vec3 c = safe3(texture2D(tSrc, vUv + o * uSrcTexel).rgb); float w = 1.0 / (1.0 + luma(c)); ws += w; return c * w; }
  void main() {
    float ws = 0.0;
    vec3 c = tap(vec2(-0.5, -0.5), ws) + tap(vec2(0.5, -0.5), ws) + tap(vec2(-0.5, 0.5), ws) + tap(vec2(0.5, 0.5), ws);
    c /= ws;
    float br = max(c.r, max(c.g, c.b));
    float s = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee); s = s * s / (4.0 * uKnee + 1e-5);
    c *= max(s, br - uThreshold) / max(br, 1e-5);
    gl_FragColor = vec4(c, 1.0);
  }`, { tSrc: { value: null }, uSrcTexel: { value: new THREE.Vector2() }, uThreshold: { value: BLOOM_T }, uKnee: { value: 0.5 } });
// down: 2x box at source-texel centres (no skipped texels, no shimmer on thin strokes)
const downMat = postMat(/* glsl */`
  uniform sampler2D tSrc; uniform vec2 uSrcTexel; varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tSrc, vUv + vec2(-0.5, -0.5) * uSrcTexel).rgb + texture2D(tSrc, vUv + vec2(0.5, -0.5) * uSrcTexel).rgb
           + texture2D(tSrc, vUv + vec2(-0.5, 0.5) * uSrcTexel).rgb + texture2D(tSrc, vUv + vec2(0.5, 0.5) * uSrcTexel).rgb;
    gl_FragColor = vec4(c * 0.25, 1.0);
  }`, { tSrc: { value: null }, uSrcTexel: { value: new THREE.Vector2() } });
// up: normalized 3x3 tent of the lower level + this level's down texture (sum; divided by the level count at the end)
const upMat = postMat(/* glsl */`
  uniform sampler2D tLow, tCur; uniform vec2 uLowTexel; varying vec2 vUv;
  void main() {
    vec2 o = uLowTexel;
    vec3 s = texture2D(tLow, vUv).rgb * 4.0
      + (texture2D(tLow, vUv + vec2(o.x, 0.0)).rgb + texture2D(tLow, vUv - vec2(o.x, 0.0)).rgb + texture2D(tLow, vUv + vec2(0.0, o.y)).rgb + texture2D(tLow, vUv - vec2(0.0, o.y)).rgb) * 2.0
      + texture2D(tLow, vUv + o).rgb + texture2D(tLow, vUv - o).rgb + texture2D(tLow, vUv + vec2(o.x, -o.y)).rgb + texture2D(tLow, vUv + vec2(-o.x, o.y)).rgb;
    gl_FragColor = vec4(s / 16.0 + texture2D(tCur, vUv).rgb, 1.0);
  }`, { tLow: { value: null }, tCur: { value: null }, uLowTexel: { value: new THREE.Vector2() } });
// composite: radial fringe (r^2), bloom, exposure, vignette, ACES fit, sRGB, split-tone, pivot contrast, grain + dither
const compU = {
  tScene: { value: null }, tBloom: { value: null }, uRes: { value: new THREE.Vector2() }, uExposure: { value: EXPOSURE },
  uBloom: { value: 0.55 }, uBloomNorm: { value: 1 / Q.bloomLevels }, uFringe: { value: flag('fringe', true) ? 0.006 : 0 },
  uVignette: { value: 0.32 }, uGrain: { value: 0.018 }, uSplit: { value: 1 }, uGrade: { value: CLAY ? 0 : 1 }, uFrame: { value: 0 },
  uFocus: { value: new THREE.Vector4(0.36, 0.55, 0.1, 0.2) }, uFocusOn: { value: 0 },   // round 5: focal window (centre uv, half size uv)
};
const compMat = postMat(/* glsl */`
  uniform sampler2D tScene, tBloom; uniform vec2 uRes; uniform float uExposure, uBloom, uBloomNorm, uFringe, uVignette, uGrain, uSplit, uGrade, uFrame, uFocusOn; uniform vec4 uFocus;
  varying vec2 vUv; ${SAFE}
  vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  vec3 srgb(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
  float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
  void main() {
    vec2 d = vUv - 0.5; float r2 = dot(d, d);
    vec2 off = d * r2 * uFringe;
    vec3 c = vec3(texture2D(tScene, vUv + off).r, texture2D(tScene, vUv).g, texture2D(tScene, vUv - off).b);
    c = safe3(c);
    float fk = uFocusOn * uGrade * (1.0 - smoothstep(0.55, 1.0, length((vUv - uFocus.xy) / uFocus.zw)));
    c += texture2D(tBloom, vUv).rgb * uBloom * uBloomNorm * mix(1.0 - 0.12 * uFocusOn * uGrade, 1.28, fk);
    c *= uExposure;
    vec2 vd = vUv - mix(vec2(0.5), uFocus.xy, 0.4 * uFocusOn * uGrade);   // vignette centre leans toward the focal shop
    vec2 qv = vd * vec2(uRes.x / max(uRes.y, 1.0), 1.0) * 1.6;
    c *= clamp(1.0 - dot(qv, qv) * uVignette * uGrade, 0.0, 1.0);
    float pk = max(c.r, max(c.g, c.b));                                    // shoulder on the peak channel, hue kept
    if (pk > 0.7) { float pk2 = 0.7 + (pk - 0.7) / (1.0 + (pk - 0.7) / 2.2); c *= pk2 / pk; }
    c = srgb(aces(c));
    float l = luma(c);
    if (uGrade > 0.5) {
      float sh = 1.0 - smoothstep(0.03, 0.38, l), hi = smoothstep(0.5, 0.95, l);
      c += uSplit * (sh * vec3(-0.008, 0.016, 0.022) + hi * vec3(0.028, 0.010, -0.022));   // teal shadows, warm highlights
      c += uSplit * (1.0 - smoothstep(0.0, 0.12, l)) * vec3(0.0, 0.010, 0.014);           // round 5: teal lift in the deepest shadows
      c = max(c, 0.0);
      c = (c - 0.3) * 1.05 + 0.3 + 0.016;                                                  // lift 0.016 > p(k-1) = 0.015: no clipped darks
      vec3 over = max(c - 0.86, 0.0);                                                      // soft top: 0.86..1 rolls off, no flat white
      c = min(c, vec3(0.86)) + 0.14 * (1.0 - exp(-over / 0.14));
    }
    vec2 fp = gl_FragCoord.xy + vec2(uFrame * 5.588, uFrame * 7.13);
    float n = ign(fp) + ign(fp + 37.0) - 1.0;                                              // triangular, -1..1
    c += n * (1.0 / 255.0) + n * uGrain * (1.0 - l) * uGrade;
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
  }`, compU);
registerResolution(compU.uRes, 'composite.uRes');

const RT_OPTS = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, colorSpace: THREE.LinearSRGBColorSpace, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false };
const sceneRT = new THREE.WebGLRenderTarget(1, 1, { ...RT_OPTS, depthBuffer: true, samples: Q.msaa });
const downRT = [], upRT = [];
for (let i = 0; i < Q.bloomLevels; i++) downRT.push(new THREE.WebGLRenderTarget(1, 1, RT_OPTS));
for (let i = 0; i < Q.bloomLevels - 1; i++) upRT.push(new THREE.WebGLRenderTarget(1, 1, RT_OPTS));
let postCalls = 0;
function pass(mat, target) { fsMesh.material = mat; renderer.setRenderTarget(target); renderer.render(fsScene, fsCam); postCalls++; }

// ---------------------------------------------------------------- size, DPR governor (perf.md §4, §14)
let govScale = 1, govLocked = !GOV, govHist = [], govLastChange = 0, govDir = 0, govFlips = 0;
const GOV_STEPS = [1, 0.85, 0.72, 0.6];   // floor 0.6 x capped DPR (>= 0.55)
let cssW = 1, cssH = 1;
function resize() {
  cssW = Math.max(1, canvas.clientWidth || innerWidth); cssH = Math.max(1, canvas.clientHeight || innerHeight);
  renderer.setPixelRatio(DPR_CAP * govScale);
  renderer.setSize(cssW, cssH, false);
  renderer.getDrawingBufferSize(bufSize);
  const w = bufSize.x, h = bufSize.y;
  sceneRT.setSize(w, h);
  let lw = w, lh = h;
  for (let i = 0; i < downRT.length; i++) { lw = Math.max(1, Math.ceil(lw / 2)); lh = Math.max(1, Math.ceil(lh / 2)); downRT[i].setSize(lw, lh); if (upRT[i]) upRT[i].setSize(lw, lh); }
  camera.aspect = w / h; applyFov(); camera.updateProjectionMatrix();
  for (const e of resRegistry) applyRes(e);
  if (!running) drawStill();
}
let baseFov = 38;
function applyFov() {
  // short-side lens rule: in portrait keep the landscape vertical angle on the width
  const a = camera.aspect, t = Math.tan(THREE.MathUtils.degToRad(baseFov / 2));
  camera.fov = a < 1 ? Math.min(80, THREE.MathUtils.radToDeg(2 * Math.atan(t / a))) : baseFov;
}
function governor(dt, now) {
  if (govLocked) return;
  govHist.push(dt);
  if (now < 3000 || now - govLastChange < 2000) { if (govHist.length > 240) govHist.shift(); return; }
  if (govHist.length < 30) return;
  const mean = govHist.reduce((a, b) => a + b, 0) / govHist.length * 1000; govHist = [];
  const i = GOV_STEPS.indexOf(govScale);
  let ni = i;
  if (mean > 26 && i < GOV_STEPS.length - 1) ni = Math.min(GOV_STEPS.length - 1, i + (mean > 45 ? 2 : 1));
  else if (mean < 14 && i > 0) ni = i - 1;
  if (ni !== i) {
    const dir = Math.sign(ni - i); if (govDir && dir !== govDir) govFlips++; govDir = dir;
    govScale = GOV_STEPS[ni]; govLastChange = now; resize();
    if (govFlips >= 2) govLocked = true;   // hysteresis: stop after an up/down flip-flop
  }
  if (now > 20000 && govFlips === 0 && govScale === 1) govLocked = true;
}

// ---------------------------------------------------------------- camera: limited orbit + collision (camera.md §2–5)
const D2R = Math.PI / 180;
const CAM_R = 0.2;   // >= near * sqrt(1 + tan^2(fovH/2) + tan^2(fovV/2)) with margin, for near 0.08
const views = {};
function buildViews() {
  const L = ctx.layout || {};
  // round 3 framing (16:9, fov 38): yaw ~4.5 deg right of round 2 (target x 1.6 -> 3.5): tree trunk ~0.08 W, lantern shop
  // ~0.37 W (focal, near the left third), gate ~0.64-0.88 W across the right third line, sampans and river in the lower
  // third; looks down ~5.9 deg so the contract's pitch 5-25 deg holds at rest
  // round 4: 0.5 m lower, 1.5 m closer and ~1.1 deg more down-look (pitch ~7.1 deg): roofs rise ~0.07 H in frame so the sky
  // band shrinks, the river and sampans take more of the lower half; the gate keeps ~0.67-0.89 W on the right third line,
  // the lantern shop ~0.36 W, tree trunk ~0.05 W. Orbit bounds unchanged.
  // round 5: ~1.7 deg yaw right (target x 3.3 -> 4.0) puts the lantern shop on the left third line (0.36 -> ~0.335 W);
  // target 0.35 m up and the camera 0.5 m back give the gate's ridge ornament ~0.1 H of headroom (was ~0.07 H); rest
  // pitch ~6.1 deg
  const camQ = new THREE.Vector3(4.8, 4.0, 19.0), tgtQ = new THREE.Vector3(4.0, 1.55, -4);
  const dirQ = tgtQ.clone().sub(camQ).normalize();
  const pivQ = camQ.clone().addScaledVector(dirQ, 14);          // a pivot on the default view ray: distance 14 at rest
  const offQ = camQ.clone().sub(pivQ);
  views.quay = { pivot: pivQ, az0: Math.atan2(offQ.x, offQ.z), pitch0: Math.asin(offQ.y / offQ.length()), dist0: 14,
    yaw: [-160 * D2R, 160 * D2R], pitch: [5 * D2R, 25 * D2R], dist: [3, 14], fov: 38, zoomToCursor: true,
    zMin: -2.0,   // turned round, the arm stops on the street in front of the pentroofs and the gate's lower eave (its box ends at -3.7, the eave at ~-3.3)
    pivotBox: new THREE.Box3(new THREE.Vector3(-20, 1.0, -3.6), new THREE.Vector3(18, 8, 12)) };   // pivot >= 1 m: close looks stay above the quay lip and the hulls
  // round 7 (user): the far bank (z ~ +34) sat behind the quay camera, whose yaw was limited to +-35 deg. Quay yaw is now
  // +-160 deg (turning round puts the camera on the street looking across the river; the arm still stops at the row and
  // the gate), min distance 3 m with zoom toward the cursor (the pivot moves to the hit point), and a third view stands
  // on the quay edge in front of the lantern shop, eye 1.75 m, looking across the river: the cafe sign at ~13 deg left of
  // centre, its reflection ~7 deg below the centre, the far houses x -90..+10 and the lightning sector (az -30..80 deg from
  // +z toward -x, elev 5-16 deg) in frame. An eye view: the camera stays at the eye, yaw/pitch turn the look direction.
  const sign = L.farBank?.signPos || new THREE.Vector3(-28, 3.2, 33.6);
  const eye = new THREE.Vector3(-2.0, 1.75, -0.45);   // x -2: the bamboo pole (-3.2, 4) sits ~10 deg right of centre, not on the sign's reflection
  const aim = Math.atan2(-(sign.x - eye.x) * 0.62, sign.z - eye.z);   // ~25 deg toward -x: sign left of centre, far houses across
  views.far = { eye, pivot: eye.clone(), az0: Math.PI - aim, pitch0: 2.5 * D2R, dist0: 12,
    yaw: [-40 * D2R, 40 * D2R], pitch: [-10 * D2R, 14 * D2R], dist: [12, 12], fov: 40 };
  const win = L.lanternShop?.window;
  const wc = win?.getCenter ? win.getCenter(new THREE.Vector3()) : new THREE.Vector3(-0.5, 1.5, -4.0);
  const fz = win?.max ? win.max.z : -3.95;
  // round 2: rest distance 1.6 -> 1.2 m and fov 46 -> 44 so the front-row lanterns (rail gap +-0.62 m) leave the frame
  // round 5: a dolly in (1.05-1.12 m, fov 42) raised lumaP50 over the night range (dark frame edges left the frame) and
  // 1.05 m touched a collider; reverted
  views.window = { pivot: new THREE.Vector3(wc.x, wc.y, fz + 0.45), az0: 0, pitch0: 6 * D2R, dist0: 1.2,
    yaw: [-18 * D2R, 18 * D2R], pitch: [-4 * D2R, 14 * D2R], dist: [1.0, 2.4], fov: 44 };
}
const colliders = [];   // Box3, already expanded by CAM_R
function buildColliders() {
  const L = ctx.layout || {}, raw = [];
  const B = (a, b) => new THREE.Box3(new THREE.Vector3(...a), new THREE.Vector3(...b));
  const boxes = Array.isArray(L.colliders) ? L.colliders.map((c) => (c?.isBox3 ? c : c?.box?.isBox3 ? c.box : null)).filter(Boolean) : [];   // Box3 or {name, box}
  if (boxes.length) raw.push(...boxes);
  else {
    raw.push(B([-16, -0.1, -16], [6, 10, -3.9]));      // shophouse row
    raw.push(B([-16, 2.3, -3.9], [6, 5.0, -2.6]));     // pentroofs and balconies
    raw.push(B([8, -0.5, -9], [14, 9, -4.4]));         // assembly-hall gate
    raw.push(B([-8.6, 0, -1.8], [-7.4, 4, -0.6]));     // tree trunk
    raw.push(B([-11.5, 3, -4], [-4.5, 8, 1.8]));       // tree crown
    raw.push(B([-14.5, -1.4, 0.9], [4.5, 0.3, 3.6]));  // moored boats
  }
  if (L.lanternShop?.front?.isBox3) raw.push(L.lanternShop.front);
  if (L.gate?.box?.isBox3) raw.push(L.gate.box);
  // round 7: the crown too (close orbit, 3 m), from the canopy ellipsoid's bounds shrunk to its dense core
  if (L.treeCanopy?.center && L.treeCanopy?.radius) raw.push(new THREE.Box3().setFromCenterAndSize(L.treeCanopy.center, L.treeCanopy.radius.clone().multiplyScalar(1.5)));
  for (const b of ctx.colliders) if (b?.isBox3) raw.push(b);
  colliders.length = 0;
  for (const b of raw) colliders.push(b.clone().expandByScalar(CAM_R));
}
const cam = { view: state.view, yaw: 0, pitch: 0, dist: 14, yawT: 0, pitchT: 0, distT: 14, arm: 14, trans: null, violations: 0,
  look: new THREE.Vector3(), pos: new THREE.Vector3(), fov: 38, pivot: new THREE.Vector3(), pivotT: new THREE.Vector3() };
const _v = new THREE.Vector3(), _o = new THREE.Vector3(), _d = new THREE.Vector3();
function resetViewState(name) {
  const v = views[name]; cam.yaw = cam.yawT = 0; cam.pitch = cam.pitchT = v.pitch0; cam.dist = cam.distT = v.dist0; cam.arm = v.dist0;
  cam.pivot.copy(v.pivot); cam.pivotT.copy(v.pivot);
}
function offsetDir(v, yaw, pitch, out) { const a = v.az0 + yaw; return out.set(Math.cos(pitch) * Math.sin(a), Math.sin(pitch), Math.cos(pitch) * Math.cos(a)); }
function segmentHit(p0, dir, len, box) {   // slab test; returns entry distance or Infinity (ignores boxes containing p0)
  if (box.containsPoint(p0)) return Infinity;
  let tmin = 0, tmax = len;
  for (const ax of ['x', 'y', 'z']) {
    const o = p0[ax], d = dir[ax], lo = box.min[ax], hi = box.max[ax];
    if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return Infinity; continue; }
    let t1 = (lo - o) / d, t2 = (hi - o) / d; if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) return Infinity;
  }
  return tmin;
}
function pushOut(p) {
  let moved = false;
  for (let it = 0; it < 3; it++) {
    let any = false;
    for (const b of colliders) {
      if (!b.containsPoint(p)) continue;
      any = moved = true;
      const dx0 = p.x - b.min.x, dx1 = b.max.x - p.x, dy0 = p.y - b.min.y, dy1 = b.max.y - p.y, dz0 = p.z - b.min.z, dz1 = b.max.z - p.z;
      const m = Math.min(dx0, dx1, dy0, dy1, dz0, dz1);
      if (m === dx0) p.x = b.min.x - 1e-3; else if (m === dx1) p.x = b.max.x + 1e-3; else if (m === dy0) p.y = b.min.y - 1e-3;
      else if (m === dy1) p.y = b.max.y + 1e-3; else if (m === dz0) p.z = b.min.z - 1e-3; else p.z = b.max.z + 1e-3;
    }
    if (!any) break;
  }
  if (p.y < 0.5) { p.y = 0.5; moved = true; }   // above the quay top and the water
  return moved;
}
function viewPose(name, out, look, useState) {
  const v = views[name];
  const yaw = useState ? cam.yaw : 0, pitch = useState ? cam.pitch : v.pitch0, dist = useState ? cam.dist : v.dist0;
  offsetDir(v, yaw, pitch, _d);
  if (v.eye) { out.copy(v.eye); look.copy(v.eye).addScaledVector(_d, -dist); return v.fov; }   // eye view: turn in place
  const piv = useState ? cam.pivot : v.pivot;
  let hit = dist;
  for (const b of colliders) hit = Math.min(hit, segmentHit(piv, _d, dist, b) - 0.02);
  if (v.zMin != null && piv.z > v.zMin && _d.z < -1e-6) hit = Math.min(hit, (v.zMin - piv.z) / _d.z);
  hit = Math.max(0.3, hit);
  if (useState) { cam.arm = hit < cam.arm ? hit : cam.arm + (hit - cam.arm) * (1 - Math.pow(0.05, cam.dt || 0.016)); hit = Math.min(hit, cam.arm); }
  out.copy(piv).addScaledVector(_d, hit); look.copy(piv);
  return v.fov;
}
function setView(name, instant = false) {
  if (!views[name]) return;
  const from = { pos: camera.position.clone(), look: cam.look.clone(), fov: baseFov };
  resetViewState(name);
  state.view = name;
  if (instant || !cam.ready) { cam.view = name; cam.trans = null; }
  else cam.trans = { to: name, fromView: cam.trans ? cam.trans.to : cam.view, from, s: 0, dur: ctx.reduced ? 0.45 : 1.6 };
  events.emit('view', { name });
  syncPanel();
}
function updateCamera(dt) {
  cam.dt = dt;
  const v = views[cam.trans ? cam.trans.to : cam.view];
  const k = 1 - Math.pow(ctx.reduced ? 1e-6 : 1e-4, dt);
  cam.yawT = THREE.MathUtils.clamp(cam.yawT, v.yaw[0], v.yaw[1]);
  cam.pitchT = THREE.MathUtils.clamp(cam.pitchT, v.pitch[0], v.pitch[1]);
  cam.distT = THREE.MathUtils.clamp(cam.distT, v.dist[0], v.dist[1]);
  cam.yaw += (cam.yawT - cam.yaw) * k; cam.pitch += (cam.pitchT - cam.pitch) * k; cam.dist += (cam.distT - cam.dist) * k;
  cam.pivot.lerp(cam.pivotT, k);
  let fov;
  if (cam.trans) {
    const T = cam.trans; T.s = Math.min(1, T.s + dt / T.dur);
    const e = T.s * T.s * (3 - 2 * T.s);
    const toFov = viewPose(T.to, _v, _o, true);
    cam.pos.lerpVectors(T.from.pos, _v, e); cam.pos.y += Math.sin(Math.PI * e) * 0.9;
    cam.look.lerpVectors(T.from.look, _o, e);
    fov = T.from.fov + (toFov - T.from.fov) * e;
    if (T.s >= 1) { cam.view = T.to; cam.trans = null; }
  } else {
    fov = viewPose(cam.view, cam.pos, cam.look, true);
  }
  if (pushOut(cam.pos)) cam.violations++;
  camera.position.copy(cam.pos); camera.lookAt(cam.look);
  if (Math.abs(fov - baseFov) > 1e-3) { baseFov = fov; applyFov(); camera.updateProjectionMatrix(); }
  camera.updateMatrixWorld();
}
function cameraInside() { let n = 0; for (const b of colliders) if (b.containsPoint(camera.position)) n++; return n; }

// pointer input: drag to orbit, wheel to zoom, click without drag = pointer.clicked for one frame
let drag = null, pendingClick = false;
function setNdc(e) { const r = canvas.getBoundingClientRect(); pointer.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); }
const onDown = (e) => { setNdc(e); pointer.down = true; drag = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0, id: e.pointerId }; try { canvas.setPointerCapture(e.pointerId); } catch {} };
const onMove = (e) => {
  setNdc(e); pointer.inside = true;
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
  if (drag.moved > 5 && !cam.trans) { canvas.classList.add('drag'); cam.yawT -= dx * 0.0045; cam.pitchT += dy * 0.0035; }
};
const onUp = (e) => {
  setNdc(e); pointer.down = false; canvas.classList.remove('drag');
  if (drag && drag.moved <= 5 && performance.now() - drag.t < 500) pendingClick = true;
  drag = null;
};
const onLeave = () => { pointer.inside = false; };
// round 7: in the quay view the wheel zooms toward what is under the cursor (collider boxes, the street y 0, the river
// y -1.1): zooming in moves the pivot toward that point by the same ratio as the distance (direction kept), zooming out
// moves it back toward the home pivot, reaching it at the max distance. The pivot stays in pivotBox and out of colliders.
const _ray = new THREE.Ray(), _hp = new THREE.Vector3(), _hq = new THREE.Vector3();
function cursorHit(ndc) {
  _ray.origin.copy(camera.position); _ray.direction.set(ndc.x, ndc.y, 0.5).unproject(camera).sub(camera.position).normalize();
  let best = 40;
  for (const b of colliders) { if (b.containsPoint(_ray.origin)) continue; if (_ray.intersectBox(b, _hq)) best = Math.min(best, _hq.distanceTo(_ray.origin)); }
  const dy = _ray.direction.y;
  if (dy < -1e-4) for (const y of [0, -1.1]) {
    const t = (y - _ray.origin.y) / dy, z = _ray.origin.z + _ray.direction.z * t;
    if (t > 0 && (y === 0 ? z <= 0 : z > 0)) best = Math.min(best, t);
  }
  return _hp.copy(_ray.origin).addScaledVector(_ray.direction, Math.max(0.5, best - 0.15));
}
const onWheel = (e) => {
  e.preventDefault(); if (cam.trans) return;
  const v = views[cam.view], old = THREE.MathUtils.clamp(cam.distT, v.dist[0], v.dist[1]);
  const nd = THREE.MathUtils.clamp(old * Math.exp(e.deltaY * 0.0012), v.dist[0], v.dist[1]);
  if (v.zoomToCursor && Math.abs(nd - old) > 1e-4) {
    if (nd < old) { setNdc(e); const H = cursorHit(pointer.ndc); cam.pivotT.sub(H).multiplyScalar(Math.pow(nd / old, 1.5)).add(H); _hq.copy(_ray.direction).negate(); }   // ^1.5: the point also drifts toward the centre
    else { cam.pivotT.lerp(v.pivot, (nd - old) / Math.max(1e-3, v.dist[1] - old)); _hq.subVectors(v.pivot, cam.pivotT).normalize(); }
    v.pivotBox.clampPoint(cam.pivotT, cam.pivotT);
    // the 1 m floor can lift the point into a box (the trunk): step back toward the camera (or home) until clear, plus
    // 0.1 m, never sideways (a sideways push left the pivot on the trunk's face and the arm collapsed to 0.3 m)
    for (let i = 0; i < 80 && colliders.some((b) => b.containsPoint(cam.pivotT)); i++) cam.pivotT.addScaledVector(_hq, 0.1);
  }
  cam.distT = nd;
};
const onKey = (e) => {
  if (e.target?.tagName === 'INPUT') return;
  if (e.key === 'h' || e.key === 'H') { hudOn = !hudOn; hudEl.style.display = hudOn ? 'block' : 'none'; }
  if (e.key === 'v' || e.key === 'V') setView({ quay: 'window', window: 'far', far: 'quay' }[state.view] || 'quay');
};
canvas.addEventListener('pointerdown', onDown); canvas.addEventListener('pointermove', onMove); canvas.addEventListener('pointerup', onUp);
canvas.addEventListener('pointercancel', onUp); canvas.addEventListener('pointerleave', onLeave); canvas.addEventListener('wheel', onWheel, { passive: false });
addEventListener('keydown', onKey);

// ---------------------------------------------------------------- clay (?clay=1): opaque meshes get one grey material
const clayMats = new Map();
function clayFor(src) {
  const key = `${src.side}|${src.alphaTest || 0}`;
  if (!clayMats.has(key)) clayMats.set(key, new THREE.MeshStandardMaterial({ color: lin(0.3, 0.3, 0.3), roughness: 0.9, metalness: 0, side: src.side, alphaTest: src.alphaTest || 0 }));
  return clayMats.get(key);
}
function applyClay() {
  if (!CLAY) return;
  scene.traverse((o) => {
    if (!o.isMesh || o.userData.noClay || o.userData._clay) return;
    const swap = (m) => (m && !m.transparent && !m.isShadowMaterial ? clayFor(m) : m);
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    o.userData._clay = true;
  });
}

// ---------------------------------------------------------------- modules
const mods = [], loaded = [], missing = [], failed = [];
async function loadModule(name) {
  let mod;
  try { mod = await import(`./${name}.js`); }
  catch (e) {
    if (e instanceof SyntaxError) { failed.push(name); err(`${name}.js: ${e.message}`); console.error(e); }
    else { missing.push(name); warn(`module ${name}.js not loaded (${e.message}); running without it`); }
    return null;
  }
  try {
    const fn = typeof mod.create === 'function' ? mod.create : name === 'materials' && typeof mod.createMaterials === 'function' ? mod.createMaterials : null;
    const api = fn ? await fn(ctx) : null;
    if (!api) { failed.push(name); warn(`${name}.js has no create() or it returned nothing`); return { mod, api: null }; }
    mods.push({ name, api, fails: 0, off: false }); loaded.push(name);
    return { mod, api };
  } catch (e) { failed.push(name); err(`${name}.create: ${e.message}`); console.error(`[core] ${name}.create threw`, e); return { mod, api: null }; }
}

// ---------------------------------------------------------------- simulation tick and render
let simT = 0, framesRendered = 0, stillFrames = 0, contextRestores = 0, sceneInfo = { calls: 0, triangles: 0, programs: 0 };
function tick(dt) {
  dt = Math.min(Math.max(dt, 0), 0.05);
  simT += dt; ctx.time = simT;
  ctx.reduced = flag('reduced') || !!mq?.matches;
  try { updateCamera(dt); } catch (e) { err('camera: ' + e.message); }
  pointer.ray.setFromCamera(pointer.ndc, camera);
  pointer.clicked = pendingClick; pendingClick = false;
  for (const m of mods) {
    if (m.off || typeof m.api.update !== 'function') continue;
    try { m.api.update(dt, simT); m.fails = 0; }
    catch (e) {
      m.fails++; err(`${m.name}.update: ${e.message}`);
      if (m.fails === 1) console.error(`[core] ${m.name}.update threw`, e);
      if (m.fails >= 30) { m.off = true; warn(`${m.name} disabled after 30 failing frames`); }
    }
  }
  pointer.clicked = false;
  // sky, fog, flash
  skyU.uT.value += dt * (ctx.reduced ? 0.3 : 1);
  skyU.uRain.value += ((state.rain ? 1 : 0) - skyU.uRain.value) * (1 - Math.pow(0.1, dt));
  scene.fog.density += (fogTarget - scene.fog.density) * (1 - Math.pow(0.1, dt));
  flash *= Math.exp(-dt / (ctx.reduced ? 0.9 : 0.13));
  if (flash < 1e-3) flash = 0;
  // lightning.js owns the envelope (ctx.fx.flash); the 'lightning' event only aims the glow. Levels keep a flash under ~2 % clipped:
  // sky core ~1.4 scene-linear (ACES ~0.8), flash light 1.6 lux on a 0.55 wall ~0.3.
  const fxFlash = Number.isFinite(ctx.fx?.flash) ? ctx.fx.flash : 0;
  const fl = Math.min(1.6, Math.max(flash, fxFlash) * (ctx.reduced ? 0.6 : 1));
  skyU.uFlash.value = fl; flashLight.intensity = fl * 1.0;
  // round 3: a rain sky has no moon glint: in rain the moon and the rim drop and turn neutral (their specular made a cold
  // dot grid on the wet tiles); the hemisphere (diffuse only, no glints) takes back most of the fill
  const rk = skyU.uRain.value;
  moon.intensity = 0.32 - 0.12 * rk; rimMoon.intensity = 0.26 - 0.11 * rk;
  moon.color.copy(MOON_C).lerp(MOON_RAIN_C, rk); rimMoon.color.copy(RIM_C).lerp(MOON_RAIN_C, rk);
  hemi.intensity = HEMI_I + 0.1 * rk + fl * 0.2;
  applyViewLights();
  lastFlash = fl;
}
function render() {
  if (contextLost) return;
  postCalls = 0;
  renderer.setRenderTarget(sceneRT);
  renderer.render(scene, camera);
  const ri = renderer.info.render;
  sceneInfo.calls = ri.calls; sceneInfo.triangles = ri.triangles; sceneInfo.programs = renderer.info.programs?.length || 0;
  // bloom
  preMat.uniforms.tSrc.value = sceneRT.texture; preMat.uniforms.uSrcTexel.value.set(1 / sceneRT.width, 1 / sceneRT.height);
  preMat.uniforms.uThreshold.value = BLOOM_T / EXPOSURE;
  pass(preMat, downRT[0]);
  for (let i = 1; i < downRT.length; i++) {
    downMat.uniforms.tSrc.value = downRT[i - 1].texture; downMat.uniforms.uSrcTexel.value.set(1 / downRT[i - 1].width, 1 / downRT[i - 1].height);
    pass(downMat, downRT[i]);
  }
  let low = downRT[downRT.length - 1];
  for (let i = downRT.length - 2; i >= 0; i--) {
    upMat.uniforms.tLow.value = low.texture; upMat.uniforms.tCur.value = downRT[i].texture; upMat.uniforms.uLowTexel.value.set(1 / low.width, 1 / low.height);
    pass(upMat, upRT[i]); low = upRT[i];
  }
  compU.tScene.value = sceneRT.texture; compU.tBloom.value = low.texture;
  compU.uFrame.value = ctx.reduced ? 0 : (framesRendered % 64);
  compU.uBloom.value = 0.78 + 0.27 * skyU.uRain.value;   // round 3: 0.55 -> 0.78 dry, 1.05 in rain (lantern halos spread in wet air)
  pass(compMat, null);
}
function drawStill() { if (contextLost || disposed || !booted) return; try { renderer.info.reset(); render(); stillFrames++; } catch (e) { err('still: ' + e.message); } }

// ---------------------------------------------------------------- HUD
const hudEl = document.getElementById('hud');
let hudOn = flag('hud');
hudEl.style.display = hudOn ? 'block' : 'none';
const ft = []; let ftLongest = 0, hitches = 0;
function stats(dt, now) {
  ft.push(dt); while (ft.length > 2 && ft.reduce((a, b) => a + b, 0) > 4) ft.shift();
  ftLongest = Math.max(ftLongest, dt); if (dt > 0.1) hitches++;
  if (!hudOn || framesRendered % 10) return;
  const s = [...ft].sort((a, b) => a - b), avg = s.reduce((a, b) => a + b, 0) / s.length, p95 = s[Math.floor(s.length * 0.95)] || 0;
  hudEl.textContent =
    `fps ${(1 / avg).toFixed(0)}  ${(avg * 1000).toFixed(1)} ms  p95 ${(p95 * 1000).toFixed(1)}  max ${(ftLongest * 1000).toFixed(0)}  hitches ${hitches}\n` +
    `calls ${sceneInfo.calls} (+${postCalls} post)  tris ${(sceneInfo.triangles / 1000).toFixed(0)}k  programs ${sceneInfo.programs}\n` +
    `DPR ${renderer.getPixelRatio().toFixed(2)} (cap ${DPR_CAP.toFixed(2)} x ${govScale}${govLocked ? ' locked' : ''})  ${bufSize.x}x${bufSize.y}  q=${qName}  view ${state.view}` +
    (HZ ? `  hz ${HZ}` : '') + (ctx.reduced ? '  reduced' : '');
}

// ---------------------------------------------------------------- control panel (DOM, English)
const panelEl = document.getElementById('panel');
function buildPanel() {
  const narrow = innerWidth < 1280 || innerHeight < 720;   // folded by default except on large screens
  panelEl.innerHTML = `<header role="button" tabindex="0" aria-expanded="${!narrow}"><span>Controls</span><span class="chev" aria-hidden="true">▾</span></header>
    <div class="body">
      <div class="grp"><div class="lbl">Rain</div><div class="row"><button data-k="rain" data-v="1">On</button><button data-k="rain" data-v="0">Off</button></div></div>
      <div class="grp"><div class="lbl">Lightning</div><div class="row"><button data-k="lightning" data-v="1">On</button><button data-k="lightning" data-v="0">Off</button></div></div>
      <div class="grp"><div class="lbl">Sound</div><div class="row"><button data-k="sound" data-v="1">On</button><button data-k="sound" data-v="0">Off</button></div></div>
      <div class="grp"><div class="lbl">View</div><div class="row"><button data-k="view" data-v="quay">Quay</button><button data-k="view" data-v="window">Window</button><button data-k="view" data-v="far">Far bank</button></div></div>
      <div class="grp"><div class="lbl">Quality</div><div class="row"><button data-k="q" data-v="low">Low</button><button data-k="q" data-v="med">Med</button><button data-k="q" data-v="high">High</button></div></div>
    </div>`;
  if (narrow) panelEl.classList.add('closed');
  const head = panelEl.querySelector('header');
  const fold = () => { panelEl.classList.toggle('closed'); head.setAttribute('aria-expanded', String(!panelEl.classList.contains('closed'))); };
  head.addEventListener('click', fold);
  head.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fold(); } });
  panelEl.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const k = b.dataset.k, v = b.dataset.v;
    if (k === 'view') setView(v);
    else if (k === 'q') { if (v !== qName) { const u = new URL(location.href); u.searchParams.set('q', v); location.href = u.toString(); } }
    else { const val = v === '1'; state[k] = val; events.emit('toggle', { key: k, value: val }); }
    syncPanel();
  });
  syncPanel();
}
function syncPanel() {
  if (!panelEl.firstChild) return;
  for (const b of panelEl.querySelectorAll('button')) {
    const k = b.dataset.k, v = b.dataset.v;
    const on = k === 'view' ? state.view === v : k === 'q' ? qName === v : (state[k] ? '1' : '0') === v;
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
  }
}

// ---------------------------------------------------------------- lifecycle (runtime.md "Page lifecycle")
let running = false, rafId = 0, timerId = 0, last = 0, onScreen = true, forcedHidden = false, contextLost = false, disposed = false, stepping = false, booted = false;
function frame(now) {
  rafId = requestAnimationFrame(frame);
  const dt = Math.min(Math.max((now - last) / 1000, 0), 0.05); last = now;
  runFrame(dt, now);
}
function runFrame(dt, now) {
  renderer.info.reset();
  tick(dt);
  try { render(); framesRendered++; } catch (e) { err('render: ' + e.message); }
  stats(dt, now); governor(dt, now);
}
function sync() {
  const run = booted && !MANUAL && !stepping && !disposed && !contextLost && onScreen && !document.hidden && !forcedHidden;
  if (run && !running) {
    running = true; last = performance.now();
    if (HZ) timerId = setInterval(() => runFrame(1 / HZ, performance.now()), 1000 / HZ);
    else rafId = requestAnimationFrame(frame);
  } else if (!run && running) {
    running = false; cancelAnimationFrame(rafId); clearInterval(timerId); rafId = timerId = 0;
    drawStill();   // never leave a blank or half-updated canvas
  }
}
const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; sync(); }) : null;
io?.observe(canvas);
const onVis = () => sync();
document.addEventListener('visibilitychange', onVis);
const onMq = () => { ctx.reduced = flag('reduced') || !!mq?.matches; events.emit('toggle', { key: 'reduced', value: ctx.reduced }); sync(); };
mq?.addEventListener?.('change', onMq);
const ro = 'ResizeObserver' in window ? new ResizeObserver(() => resize()) : null;
ro?.observe(canvas);
addEventListener('resize', resize);
const msgEl = document.getElementById('msg');
const onLost = (e) => { e.preventDefault(); contextLost = true; msgEl.textContent = 'Graphics context lost; restoring…'; msgEl.style.display = 'block'; sync(); };
const onRestored = () => {
  contextLost = false; contextRestores++; msgEl.style.display = 'none';
  renderer.shadowMap.needsUpdate = true;
  for (const m of mods) { try { m.api.onContextRestored?.(); } catch (e) { err(`${m.name}.onContextRestored: ${e.message}`); } }
  if (matLib && !mods.some((m) => m.api === matLib)) { try { matLib.onContextRestored?.(); } catch (e) { err('materials.onContextRestored: ' + e.message); } }
  resize(); drawStill(); sync();
};
canvas.addEventListener('webglcontextlost', onLost, false);
canvas.addEventListener('webglcontextrestored', onRestored, false);

function dispose() {
  if (disposed) return; disposed = true; sync();
  cancelAnimationFrame(rafId); clearInterval(timerId);
  io?.disconnect(); ro?.disconnect(); mq?.removeEventListener?.('change', onMq);
  document.removeEventListener('visibilitychange', onVis); removeEventListener('resize', resize); removeEventListener('keydown', onKey);
  canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('pointermove', onMove); canvas.removeEventListener('pointerup', onUp);
  canvas.removeEventListener('pointercancel', onUp); canvas.removeEventListener('pointerleave', onLeave); canvas.removeEventListener('wheel', onWheel);
  canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onRestored);
  for (const m of [...mods].reverse()) { try { m.api.dispose?.(); } catch (e) { err(`${m.name}.dispose: ${e.message}`); } }
  const seen = new Set();
  scene.traverse((o) => {
    if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
    for (const m of [].concat(o.material || [])) if (!seen.has(m)) { seen.add(m); for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose(); }
  });
  for (const m of [preMat, downMat, upMat, compMat, ...fbCache.values(), ...clayMats.values()]) m.dispose();
  fsGeo.dispose(); sceneRT.dispose(); for (const r of [...downRT, ...upRT]) r.dispose();
  for (const l of [moon, rimMoon, ...pointLights, ...spills]) l.shadow?.map?.dispose();
  listeners.clear(); renderer.dispose();
}
window.__lifecycle = {
  setHidden(b) { forcedHidden = !!b; sync(); },
  loseContext() { loseExt?.loseContext(); },
  restoreContext() { loseExt?.restoreContext(); },
  dispose,
  get running() { return running; },
};

// ---------------------------------------------------------------- page contract: __check, __renderAt, __step, views
function moduleChecks() {
  const out = {};
  for (const m of mods) { if (typeof m.api.check !== 'function') continue; try { out[m.name] = m.api.check(); } catch (e) { out[m.name] = { error: e.message }; } }
  if (matLib && !mods.some((m) => m.api === matLib) && typeof matLib.check === 'function') { try { out.materials = matLib.check(); } catch (e) { out.materials = { error: e.message }; } }
  return out;
}
function signInView() {   // round 7: the far-bank cafe sign's position projects inside the frame (in front of the camera)
  const s = ctx.layout?.farBank?.signPos; if (!s) return false;
  camera.updateMatrixWorld(); _fc.copy(s).project(camera);
  return _fc.z > -1 && _fc.z < 1 && Math.abs(_fc.x) <= 1 && Math.abs(_fc.y) <= 1;
}
window.__check = () => ({
  t: +simT.toFixed(4),
  errors: [...errors], errorCount: errors.length, warnings: [...warnings], overlaps: [], fuzz: [],
  webglContexts, framesRendered, stillFrames, contextRestores, resolutionMismatch: resolutionMismatch(),
  resolutions: resRegistry.map((e) => ({ label: e.label, value: [e.uniform.value?.x, e.uniform.value?.y] })),
  paused: !running, reduced: ctx.reduced, view: state.view, hz: HZ || null, q: qName, seed: SEED, clay: CLAY, state: { ...state },
  modules: { loaded: [...loaded], missing: [...missing], failed: [...failed], disabled: mods.filter((m) => m.off).map((m) => m.name), materials: matLib ? 'materials.js' : 'fallback' },
  info: { render: { ...sceneInfo }, post: { calls: postCalls }, buffer: [bufSize.x, bufSize.y], pixelRatio: +renderer.getPixelRatio().toFixed(3), dprCap: DPR_CAP, governor: { scale: govScale, locked: govLocked } },
  camera: { pos: camera.position.toArray().map((v) => +v.toFixed(3)), target: cam.look.toArray().map((v) => +v.toFixed(3)), fov: +camera.fov.toFixed(2), inside: cameraInside(), pushes: cam.violations, colliders: colliders.length, pivot: cam.pivot.toArray().map((v) => +v.toFixed(3)), yawLimitDeg: views[cam.view] ? +(views[cam.view].yaw[1] / D2R).toFixed(1) : null },
  farBankSignInView: signInView(), minOrbitDistance: views.quay ? views.quay.dist[0] : null,
  light: { points: pointLights.length, kinds: pointLights.map((l) => l.userData.kind).join(','), spills: spills.length, gateRim: gateRim ? +gateRim.intensity.toFixed(2) : 0, ...fixtureReport(), focusOn: +compU.uFocusOn.value.toFixed(2), focus: compU.uFocus.value.toArray().map((v) => +v.toFixed(3)), viewMix: +viewMix.toFixed(3), shadowed: pointLights.filter((l) => l.castShadow).length + (moon.castShadow ? 1 : 0), exposure: EXPOSURE, bloomThreshold: BLOOM_T, flash: +lastFlash.toFixed(3) },
  ...moduleChecks(),
});
window.__renderAt = async (t, warm = 3) => {
  if (t < simT - 1e-6) { for (const m of mods) { try { m.api.reset?.(); } catch (e) { err(`${m.name}.reset: ${e.message}`); } } simT = 0; }
  let guard = 0; const h = 1 / 60;
  while (simT < t - 1e-6 && guard++ < 36000) tick(Math.min(h, t - simT));
  for (let i = 0; i < warm; i++) { renderer.info.reset(); tick(0); render(); }
  renderer.info.reset(); tick(0); render(); framesRendered++;
  await new Promise((r) => requestAnimationFrame(() => r()));
};
window.__step = (seconds = 1) => {   // fixed ticks of 1/hz (or 1/60), then one render; stops the self-running loop
  stepping = true; sync();
  const h = 1 / (HZ || 60), n = Math.round(seconds / h);
  for (let i = 0; i < n - 1; i++) tick(h);
  renderer.info.reset(); if (n > 0) tick(h);
  render(); framesRendered++;
  return window.__check();
};
window.__setView = (name, instant = true) => setView(name, instant);
window.__setCamera = ({ pos, target, fov } = {}) => {
  // free placement for tests: sets the quay orbit so that the camera sits at pos looking at target (clamped by the bounds)
  if (pos && target) {
    const v = views[cam.view], p = new THREE.Vector3(...pos), tg = new THREE.Vector3(...target);
    v.pivot.copy(tg); if (v.eye) v.eye.copy(p); const off = p.clone().sub(tg); v.az0 = Math.atan2(off.x, off.z); v.pitch0 = Math.asin(off.y / off.length()); v.dist0 = off.length();
    v.dist = [Math.min(v.dist[0], v.dist0), Math.max(v.dist[1], v.dist0)]; resetViewState(cam.view);
  }
  if (fov) views[cam.view].fov = fov;
  updateCamera(0); if (!running) drawStill();
};

// ---------------------------------------------------------------- boot
async function boot() {
  resize();
  buildViews(); buildColliders(); resetViewState(cam.view); updateCamera(0); cam.ready = true;
  // materials first (its own API: create(ctx) returning { get }, or a module-level get)
  const mres = await loadModule('materials');
  if (mres) { const lib = mres.api?.get ? mres.api : (typeof mres.mod?.get === 'function' ? mres.mod : null); if (lib) matLib = lib; else warn('materials.js loaded but exposes no get(); grey fallback used'); }
  // town second: it fills ctx.layout
  const tres = await loadModule('town');
  if (tres?.api?.layout) Object.assign(ctx.layout, tres.api.layout);
  if (tres?.mod?.layout) Object.assign(ctx.layout, tres.mod.layout);
  buildViews(); buildColliders(); placePracticals(); resetViewState(cam.view);
  // optional modules; ?modules=a,b adds more (a file that is missing is skipped with a warning)
  const extra = (P.get('modules') || '').split(',').map((s) => s.trim()).filter((s) => /^[a-z0-9-]+$/.test(s));
  const OPTIONAL = ['water', 'rain', 'lightning', 'beams', 'screens', 'cloth', 'intro', 'audio'];
  await Promise.all([...new Set([...OPTIONAL, ...extra])].map(loadModule));
  applyClay();
  // additive materials with fog: fade to black with distance instead of adding fog colour (see fog_fragment)
  scene.traverse((o) => {
    for (const m of [].concat(o.material || [])) if (m?.fog && m.blending === THREE.AdditiveBlending && !m.defines?.FOG_ADDITIVE) { m.defines = { ...(m.defines || {}), FOG_ADDITIVE: '' }; m.needsUpdate = true; }
  });
  // initial toggles from the URL, so modules that ignore ctx.state still follow ?rain=0 / ?lightning=0
  if (!state.rain) events.emit('toggle', { key: 'rain', value: false });
  if (!state.lightning) events.emit('toggle', { key: 'lightning', value: false });
  events.on('enter', () => {
    if (state.entered) return; state.entered = true; applyClay();
    if (!MANUAL || flag('panel')) { if (!flag('panel', true)) return; panelEl.hidden = false; buildPanel(); }
  });
  if (SKIP_INTRO || !loaded.includes('intro')) events.emit('enter', { skipped: true });
  setView(state.view, true);
  updateCamera(0);
  try { renderer.compile(scene, camera); } catch (e) { err('compile: ' + e.message); }
  const t0 = +P.get('t') || 0;
  if (t0 > 0) { const h = 1 / 60; while (simT < t0 - 1e-6) tick(Math.min(h, t0 - simT)); }
  else tick(0);
  booted = true;
  renderer.info.reset(); render(); framesRendered++;
  // ?manual: nothing ticks before __step / __renderAt, but draw a second frame (same t) so the water mirror and bloom targets
  // settle and the page counts >= 2 drawn frames (round 1: the hz gates waited for 2 frames and timed out at 1)
  if (MANUAL) { renderer.info.reset(); render(); framesRendered++; }
  window.__ready = true;
  sync();
}
boot().catch((e) => { err('boot: ' + e.message); console.error(e); booted = true; try { render(); } catch {} window.__ready = true; sync(); });
