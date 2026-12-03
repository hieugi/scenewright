// Demo 09: an endless pop-up paper diorama explored on foot. 100 % code (no image, model or audio files).
// Page contract: scenewright-director conventions.md. Gameplay: scenewright-gameplay (fixed step, input, save). Camera: procedural camera.md §10–11.
import * as THREE from 'three';
import { buildAtlas, PAL } from './prints.js';
import { U, makeFibreTexture, makeCardMaterial, makeGroundMaterial, makePost, PATCH_OK, makeBatchDepthMaterial, makeRippleMaterial, makeFootprintMaterial, makeGlowDotMaterial, makeBitMaterial, makeRainMaterial, makeSplashMaterial } from './look.js';
import { createPaperWorld, T, CAM_YAW, card as cardGeoOf, houseGeo, hOf, RATIO, HERO_H } from './world.js';
import { createBiomes, BIOMES, NB, LOOK, blendColor, blendNum } from './biomes.js';
import { createTraveller, createCreatures, createScraps, H } from './actors.js';
import { createAudio } from './audio.js';
import { createLife, WEATHERS } from './life.js';
import { createDrift } from './waterlife.js';
import { FollowCamera, SightAssist, smoothDamp } from './lib/follow-camera.js';
import { clampDt, fixedStepper, createBus, createSaveStore, gridAStar, stringPull } from './lib/game-core.js';
import { hash2 } from './lib/wfc.js';

const Q = new URLSearchParams(location.search);
{ const h = location.hash.slice(1); if (/^[a-z]+$/.test(h)) Q.set('biome', h); }   /* #jungle opens that land: hosts that keep only a plain #name (no query string), e.g. a shared artifact link */
const flag = (k) => Q.has(k) && Q.get(k) !== '0';
const PINERAIN = flag('pinerain'), REFL = Q.get('refl') !== '0';
const MANUAL = flag('manual'), CHECK = flag('check'), CLAY = flag('clay'), DIAG = Q.get('diag') || '';
const SEED_STR = Q.get('seed') || 'meadow', SEED = (hash2(SEED_STR.length, [...SEED_STR].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) | 0, 3) >>> 0) % 1e6;
const QUALITY = { low: { dpr: 1, shadow: 1024, taps: 14, msaa: 4 }, med: { dpr: 1.25, shadow: 2048, taps: 14, msaa: 4 }, high: { dpr: 2, shadow: 2048, taps: 24, msaa: 4 } };
const qName = QUALITY[Q.get('q')] ? Q.get('q') : 'low', q = QUALITY[qName];
const errors = [], invariants = [];
const bus = createBus({ onError: (n, e) => errors.push(`${n}: ${e.message}`) });
window.addEventListener('error', (e) => errors.push(String(e.message)));

// ---------------------------------------------------------------- renderer, scene, lights
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(q.dpr, window.devicePixelRatio || 1));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace;  // the post pass grades + encodes
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(28, 16 / 9, 0.5, 60);
const key = new THREE.DirectionalLight(0xfff0d8, 2.6); key.castShadow = true;
key.shadow.mapSize.set(q.shadow, q.shadow); const SC = key.shadow.camera; SC.left = -10; SC.right = 10; SC.top = 10; SC.bottom = -10; SC.near = 1; SC.far = 44;
key.shadow.bias = -0.0006; key.shadow.normalBias = 0.02; key.shadow.radius = 3;
const fill = new THREE.DirectionalLight(0xfff6ea, 0.75);                        // frontal fill from the camera side (~0.3 of key)
const hemi = new THREE.HemisphereLight(0xffe9cc, 0xb08a52, 0.9);
scene.add(key, key.target, fill, fill.target, hemi);

makeFibreTexture();
const atlasCanvas = buildAtlas(1);
const atlas = new THREE.CanvasTexture(atlasCanvas); atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); atlas.generateMipmaps = true; atlas.minFilter = THREE.LinearMipmapLinearFilter;   // round 5: anisotropy 4 -> 8, crisp prints at a grazing view
const cardMat = makeCardMaterial(atlas), groundMat = makeGroundMaterial(), batchMat = makeCardMaterial(atlas, { batch: true }), depthMat = makeBatchDepthMaterial(atlas);
const decalMat = makeCardMaterial(atlas, { decal: true });   // round 8: ground prints get their own program (water ripple strokes + reflections)
cardMat.alphaToCoverage = true; batchMat.alphaToCoverage = true; decalMat.alphaToCoverage = true;   // with MSAA: smooth cut-out edges instead of stair steps
U.uClay.value = CLAY ? 1 : 0;
U.uSightOn.value = Q.get('sightcut') === '0' ? 0 : 1;   // ?sightcut=0 turns the crown cut-out off (A/B)
const ground = new THREE.Mesh(new THREE.PlaneGeometry(48, 48).rotateX(-Math.PI / 2), groundMat);
ground.geometry.setAttribute('aGlow', new THREE.Float32BufferAttribute(new Float32Array(ground.geometry.attributes.position.count), 1));
ground.receiveShadow = true; scene.add(ground);

const biomes = createBiomes(SEED); biomes.centre(0, 0, T, U);
const world = createPaperWorld({ seed: SEED, cardMat, batchMat, depthMat, scene, biomes, decalMat });
// ripple rings on water (lighting-post.md §12): a pool of instanced quads, one per footfall in the river, ~1 s each
const RIPPLES = 28, rippleGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), rippleAge = new THREE.InstancedBufferAttribute(new Float32Array(RIPPLES).fill(1), 1);
rippleGeo.setAttribute('aAge', rippleAge);
const ripples = new THREE.InstancedMesh(rippleGeo, makeRippleMaterial(), RIPPLES); ripples.frustumCulled = false; ripples.count = RIPPLES; ripples.renderOrder = 1; scene.add(ripples);
const rip = Array.from({ length: RIPPLES }, () => ({ x: 0, z: 0, t: 99, size: 0.3 })); let ripNext = 0, ripLive = 0;
function spawnRipple(x, z, size = 0.62) { const r = rip[ripNext]; ripNext = (ripNext + 1) % RIPPLES; r.x = x; r.z = z; r.t = 0; r.size = size; }
const _rm = new THREE.Matrix4();
function updateRipples(dt) {
  ripLive = 0;
  for (let i = 0; i < RIPPLES; i++) { const r = rip[i]; r.t += dt; const a = Math.min(1, r.t / 1.1); if (a < 1) ripLive++; const sc = r.size * (0.25 + 0.75 * (1 - (1 - a) ** 2)) * (a < 1 ? 1 : 0); _rm.makeScale(sc, 1, sc).setPosition(r.x, 0.006, r.z); ripples.setMatrixAt(i, _rm); rippleAge.setX(i, a); }
  ripples.instanceMatrix.needsUpdate = true; rippleAge.needsUpdate = true;
}
// rain splashes (round 9b, user: "the water doesn't react when drops hit"): rings on visible water, tiny crowns on the
// ground and paths; one instanced quad each, a fixed pool, spawn points from a counter hash so captures are repeatable
const SPLASH = 140, splashGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), splashAK = new THREE.InstancedBufferAttribute(new Float32Array(SPLASH * 2).fill(1), 2);
splashGeo.setAttribute('aAK', splashAK);
const splashes = new THREE.InstancedMesh(splashGeo, makeSplashMaterial(), SPLASH); splashes.frustumCulled = false; splashes.count = SPLASH; splashes.renderOrder = 1; splashes.visible = false; scene.add(splashes);
const spl = Array.from({ length: SPLASH }, () => ({ x: 0, z: 0, t: 99, life: 1, size: 0.1, kind: 0 })); let splNext = 0, splAcc = 0, splSeq = 0, splLive = 0;
const splH = (i, k) => hash2(i, k, 9091) / 4294967296;   /* the wfc hash: a plain multiply hash put consecutive drops on one spot */
function updateSplashes(dt, cx, cz, rate) {
  splAcc += dt * rate; let tries = 0;
  while (splAcc >= 1 && tries < 64) {
    splAcc -= 1; tries++; const i = splSeq++, x = cx + (splH(i, 1) - 0.5) * 9, z = cz + (splH(i, 2) - 0.62) * 7, s = world.surfaceAt(x, z);
    if (s === 'ice' || s === 'bridge') continue;
    const wet = s === 'river' || s === 'pond'; if (!wet && splH(i, 4) > 0.4) continue;   /* every drop on water rings; 40 % of the dry ones show a crown */
    const r = spl[splNext]; splNext = (splNext + 1) % SPLASH;
    r.x = x; r.z = z; r.t = 0; r.kind = wet ? 0 : 1; r.life = wet ? 0.8 : 0.32; r.size = wet ? 0.2 + 0.12 * splH(i, 3) : 0.1 + 0.05 * splH(i, 3);
  }
  splLive = 0;
  for (let i = 0; i < SPLASH; i++) { const r = spl[i]; r.t += dt; const a = Math.min(1, r.t / r.life); if (a < 1) splLive++; const sc = a < 1 ? r.size : 0; _rm.makeScale(sc, 1, sc).setPosition(r.x, 0.007, r.z); splashes.setMatrixAt(i, _rm); splashAK.setXY(i, a, r.kind); }
  splashes.instanceMatrix.needsUpdate = true; splashAK.needsUpdate = true; splashes.visible = splLive > 0;
}
// footprints in snow (round 7, user: lively details): a pool of instanced decals, one per footfall on snowy ground, ~7 s
const PRINTS = 40, printGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), printAge = new THREE.InstancedBufferAttribute(new Float32Array(PRINTS).fill(1), 1);
printGeo.setAttribute('aAge', printAge);
const prints = new THREE.InstancedMesh(printGeo, makeFootprintMaterial(), PRINTS); prints.frustumCulled = false; prints.count = PRINTS; prints.renderOrder = 1; scene.add(prints);
const fp = Array.from({ length: PRINTS }, () => ({ x: 0, z: 0, yaw: 0, t: 99 })); let fpNext = 0;
function spawnPrint(x, z, yaw) { const f = fp[fpNext]; fpNext = (fpNext + 1) % PRINTS; f.x = x; f.z = z; f.yaw = yaw; f.t = 0; }
const _pq = new THREE.Quaternion(), _py = new THREE.Vector3(0, 1, 0), _ps = new THREE.Vector3(), _pp = new THREE.Vector3();
function updatePrints(dt) { for (let i = 0; i < PRINTS; i++) { const f = fp[i]; f.t += dt; const a = Math.min(1, f.t / 7); _rm.compose(_pp.set(f.x, 0.005, f.z), _pq.setFromAxisAngle(_py, f.yaw), _ps.set(a < 1 ? 0.085 : 0, 1, a < 1 ? 0.13 : 0)); prints.setMatrixAt(i, _rm); printAge.setX(i, a); } prints.instanceMatrix.needsUpdate = true; printAge.needsUpdate = true; }
const trav = createTraveller(cardMat); scene.add(trav.root);
const save = createSaveStore({
  key: `tb-demo09:${SEED_STR}`, version: 1, storage: (() => { try { return window.localStorage; } catch { return null; } })(),
  persist: !(MANUAL || Q.has('shot')) || flag('save'), blank: () => ({ collected: [], count: 0, night: false, pos: null }),
  onEvent: (n, d) => bus.emit(n, d),
});
if (Q.has('newgame')) save.reset();
const creatures = createCreatures(cardMat, scene, world, SEED);
const fxMat = makeCardMaterial(atlas, { noAO: true }); fxMat.alphaToCoverage = true;
const rainMat = makeRainMaterial();   // round 9b (user: "no raindrops visible"): screen-width streaks, see look.js
const life = createLife({ cardMat, fxMat, glowMat: makeGlowDotMaterial(), bitMat: makeBitMaterial(atlas), flakeMat: makeBitMaterial(atlas, { billboard: true, floor: 1 }), rainMat, scene, seed: SEED, firstFlock: Q.has('flock') ? +Q.get('flock') : null });
const drift = createDrift({ fxMat, scene, world, seed: SEED });   // round 8: leaves / snowflakes drifting with the current, butterflies over some flower beds
// weather: 'auto' (default) follows the biome (paper snow in the snowy hamlet), else a fixed mode from ?weather= or R
let autoWeather = !Q.has('weather') || Q.get('weather') === 'auto'; life.setMode(autoWeather ? 'clear' : Q.get('weather'));
const audio = createAudio();
const scraps = createScraps(cardMat, scene, world, save, (n) => { audio.chime(n); bus.emit('game:collect', { count: n }); hint(`${n} paper scrap${n > 1 ? 's' : ''}`); });

// post
const post = makePost(q.taps);
let rt = null;
function resize() {
  const w = window.innerWidth, h = window.innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h;
  camera.fov = w < h ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(28) / 2) / camera.aspect * (16 / 9) * 0.75)) : 28;   // short side keeps the lens (formats.md §2)
  camera.updateProjectionMatrix();
  const pw = Math.floor(w * renderer.getPixelRatio()), ph = Math.floor(h * renderer.getPixelRatio());
  rt?.dispose(); rt = new THREE.WebGLRenderTarget(pw, ph, { type: THREE.HalfFloatType, samples: q.msaa, depthTexture: new THREE.DepthTexture(pw, ph) });
  post.mat.uniforms.tColor.value = rt.texture; post.mat.uniforms.tDepth.value = rt.depthTexture; post.mat.uniforms.uRes.value.set(pw, ph); rainMat.uniforms.uRes.value.set(pw, ph);
}
window.addEventListener('resize', resize); resize();
// ---------------------------------------------------------------- water reflections (round 8)
// User: "water reflects the hero and the creatures swimming in/on it; reed clumps in the water reflect too". A planar
// mirror (lighting-post.md §12): the reflectable layer (cards, cottages, the hero, ducks) rendered from the camera
// mirrored in the water plane into a half-res target, only while open water is near; the water prints sample it through
// uReflMat with a small ripple wobble, masked to their teal texels. Cost: one extra pass of ~6 + hero draw calls at 1/4
// the pixels, skipped entirely when no water is within ~6 tiles.
const LAYER_REFL = 1, mirrorCam = new THREE.PerspectiveCamera(), reflRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
U.uRefl.value = reflRT.texture;
const TEXM = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1), WATER_Y = 0.003;
const _rot = new THREE.Matrix4(), _look = new THREE.Vector3(), _cc = new THREE.Color();
for (const m of [world.batches[0].mesh, world.batches[1].mesh, ...['house', 'house_snow', 'house_adobe'].map((k) => world.sets[k].mesh)]) m.layers.enable(LAYER_REFL);
trav.root.traverse((o) => o.layers.enable(LAYER_REFL));
for (const l of [key, fill, hemi]) l.layers.enable(LAYER_REFL);
mirrorCam.layers.set(LAYER_REFL);
const reflStats = { on: false, calls: 0 };
function waterNear() { const wx = Math.floor(P.x / T), wz = Math.floor(P.z / T); for (const st of world.tiles.values()) if ((st.pond && st.pond.kind !== 'ice') || st.id === 'river' || st.id === 'river_bend' || st.id === 'bridge') { if (Math.abs(st.wx - wx) <= 6 && Math.abs(st.wz - wz) <= 6) return true; } return false; }
function drawReflection() {
  reflStats.on = REFL && waterNear(); U.uReflK.value = reflStats.on ? (DIAG === 'refl' ? 2 : 1) : 0; if (!reflStats.on) return;
  // live play refreshes the mirror every other frame (half the extra draw calls on average; one frame of lag on a
  // reflection is invisible); frame-exact captures refresh it every frame
  if (!MANUAL && (reflStats.tick = (reflStats.tick || 0) + 1) % 2) return;
  const w = Math.max(4, rt.width >> 1), h = Math.max(4, rt.height >> 1); if (reflRT.width !== w || reflRT.height !== h) reflRT.setSize(w, h);
  // mirror the camera in the plane y = WATER_Y (three Reflector maths without the oblique clip: nothing stands below the water)
  _rot.extractRotation(camera.matrixWorld); _look.set(0, 0, -1).applyMatrix4(_rot).add(camera.position);
  mirrorCam.position.set(camera.position.x, 2 * WATER_Y - camera.position.y, camera.position.z);
  mirrorCam.up.set(0, 1, 0).applyMatrix4(_rot); mirrorCam.up.y = -mirrorCam.up.y;
  mirrorCam.lookAt(_look.x, 2 * WATER_Y - _look.y, _look.z); mirrorCam.near = camera.near; mirrorCam.far = camera.far;
  mirrorCam.updateMatrixWorld(); mirrorCam.projectionMatrix.copy(camera.projectionMatrix); mirrorCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
  U.uReflMat.value.copy(TEXM).multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse);
  for (const c of creatures.all) if (c.kind === 'duck') c.m.layers.enable(LAYER_REFL);
  const sight = U.uSightOn.value, sm = renderer.shadowMap.autoUpdate, a = renderer.getClearAlpha(); renderer.getClearColor(_cc);
  U.uSightOn.value = 0; renderer.shadowMap.autoUpdate = false; renderer.setClearColor(0x000000, 0);
  renderer.setRenderTarget(reflRT); renderer.clear(); renderer.render(scene, mirrorCam); reflStats.calls = renderer.info.render.calls;
  renderer.setClearColor(_cc, a); renderer.shadowMap.autoUpdate = sm; U.uSightOn.value = sight;
}

// ---------------------------------------------------------------- views and camera
// a long lens looking down ~32° (diorama framing, camera.md §11): the ground runs past every edge, big near cards blur
const VIEWS = { hero: { dist: 10, pitch: 32 }, wide: { dist: 13.5, pitch: 36 }, close: { dist: 6.2, pitch: 28 }, portrait: { dist: 2.6, pitch: 42 } };
let view = VIEWS[Q.get('view')] || VIEWS.hero;
const follow = new FollowCamera({ x: 0, y: 0, z: 0 }, { still: { x: 1.0, y: 0.3, z: 0.7 }, hard: { x: 2.4, y: 0.8, z: 1.5 }, lookAhead: 0.9, leadDelay: 0.6 });
const sight = new SightAssist();
const camOff = { pitch: 0, yaw: 0, vp: 0, vy: 0 };
function camPose(focus, off = { pitch: 0, yaw: 0 }) {
  const p = THREE.MathUtils.degToRad(view.pitch) + off.pitch, yw = CAM_YAW + off.yaw, d = view.dist;   // camera ~22° off the grid: roads read as diagonals
  return new THREE.Vector3(focus.x + Math.sin(yw) * Math.cos(p) * d, d * Math.sin(p), focus.z + Math.cos(yw) * Math.cos(p) * d);
}
function blockedCount(off) {          // 3 probe rays (thigh, chest, hat) against the occluders of upright tiles
  const cp = camPose(follow.focus, off), occ = world.occluders(P.x, P.z); let n = 0;
  for (const hy of [0.12, 0.28, 0.45]) {
    let hit = false;
    for (let i = 1; i < 14 && !hit; i++) {
      const u = i / 14, x = cp.x + (P.x - cp.x) * u, y = cp.y + (hy - cp.y) * u, z = cp.z + (P.z - cp.z) * u;
      for (const b of occ) { const r = b.box ? 0.6 * 1.06 : b.r, top = b.box ? b.h : b.h * 0.95; if (y < top && y > (b.box ? 0 : b.h * 0.2) && Math.hypot(x - b.x, z - b.z) < r) { hit = true; break; } }   // crowns start above the trunk
    }
    if (hit) n++;
  }
  return n;
}

// ---------------------------------------------------------------- player, input
const P = { x: 0, z: 0, vx: 0, vz: 0, target: null, route: null, stuckT: 0, lastD: Infinity, wade: 0, idleRip: 0 };
const stats = { wadeSteps: 0 };
const START_BIOME = BIOMES.indexOf(Q.get('biome')), START = Q.get('start') || '', LINEUP = Q.has('lineup'), FOLDTEST = flag('foldtest');
function findStart() {
  const site = START_BIOME >= 0 ? biomes.nearest(START_BIOME) : { x: 0, z: 0 }, ox = Math.floor(site.x), oz = Math.floor(site.z);
  const nearHouse = (tx, tz) => { for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (world.wfc.tileAt(tx + dx, tz + dz).id === 'house') return true; return false; };
  const want = START === 'river' ? (id) => id === 'river' : START === 'pond' ? (id) => id === 'pond' : START === 'village' ? (id, tx, tz) => id === 'road' && nearHouse(tx, tz) : (id) => id === 'meadow' || id.startsWith('road');
  for (let r = 0; r < 14; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
    const tx = ox + dx, tz = oz + dz, { id, rot } = world.wfc.tileAt(tx, tz), cx = (tx + 0.5) * T, cz = (tz + 0.5) * T;
    if (!want(id, tx, tz) || (START_BIOME >= 0 && biomes.at(tx + 0.5, tz + 0.5) !== START_BIOME)) continue;
    if (START === 'river') { const ax = rot % 2 === 0; START_DIR = ax ? [1, 0] : [0, 1]; const st = [cx - START_DIR[0] * 0.62, cz - START_DIR[1] * 0.62]; if (!world.blocked(st[0], st[1], 0.2)) return st; continue; }
    if (START === 'pond') { const front = world.wfc.tileAt(tx, tz + 1).id; if (front === 'house' || front === 'forest') continue; START_DIR = [0, -1]; return [cx + 0.25, cz + 0.98]; }   // nothing tall between the camera and the pond
    if (!world.blocked(cx, cz, 0.2)) return [cx, cz];
  }
  return [0.8, 0.8];
}
let START_DIR = null;
function resetPlayer() { const s = save.data.pos && !MANUAL && START_BIOME < 0 && !START ? save.data.pos : findStart(); P.x = s[0]; P.z = s[1]; P.vx = P.vz = 0; P.target = null; P.route = null; P.wade = 0; follow.focus = { x: P.x, y: 0, z: P.z }; biomes.centre(P.x / T, P.z / T, T, U); look.w = biomes.weights(P.x / T, P.z / T).slice(); }
const keys = new Set();
function toggleNight() { night.target = night.target ? 0 : 1; save.data.night = !!night.target; save.touch(); panelSync(); }
function setWeather(m) { if (m === 'auto') autoWeather = true; else { autoWeather = false; life.setMode(m); } applyNight(night.k); panelSync(); }
// ---------------------------------------------------------------- control panel (round 9)
// User: "a HUD to choose the biome, day / night...; choosing a biome reopens the page with the biome parameter". A paper
// card at the top right, collapsible: biome buttons reload with ?biome=<name> (other params kept, start-position params
// dropped), Day/Night and Weather and View and Run act live. Never takes keyboard focus (WASD keeps working) and never
// passes clicks to the canvas (click-to-walk). Hidden under ?manual unless ?panel=1; ?panel=0 hides it. Icons are SVG
// paths written here (no image files).
const ICON = {
  farm: '<path d="M2 14h12M4 14V8l4-3 4 3v6" fill="#f2c4a0" stroke="#3b2414"/><path d="M4 8l4-3 4 3" fill="none" stroke="#b9472b" stroke-width="2"/>',
  pine: '<path d="M8 1L3 9h3l-3 4h10l-3-4h3z" fill="#4e7646" stroke="#2f5236"/><rect x="7" y="13" width="2" height="2" fill="#9a6238"/>',
  snow: '<path d="M8 1v14M2 4.5l12 7M2 11.5l12-7" stroke="#6f8fba" stroke-width="1.6"/><circle cx="8" cy="8" r="1.8" fill="#fff" stroke="#6f8fba"/>',
  desert: '<path d="M7 15V4M7 7H4V4M7 9h3V6" stroke="#4a7339" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M1 15h14" stroke="#c89a60"/>',
  jungle: '<path d="M8 15V8" stroke="#6e5a42" stroke-width="2"/><path d="M8 8C3 8 1 5 2 3c3 0 5 2 6 5 1-3 3-5 6-5 1 2-1 5-6 5z" fill="#3f7a3a" stroke="#1f3d24"/>',
  spring: '<g fill="#f2a8c0" stroke="#b8485e"><circle cx="8" cy="4.5" r="2.4"/><circle cx="4.7" cy="7" r="2.4"/><circle cx="11.3" cy="7" r="2.4"/><circle cx="6" cy="10.8" r="2.4"/><circle cx="10" cy="10.8" r="2.4"/></g><circle cx="8" cy="8" r="1.6" fill="#f2c030"/>',
  day: '<circle cx="8" cy="8" r="3.4" fill="#f2c030" stroke="#b8862a"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6L13 13M3 13l1.4-1.4M11.6 4.4L13 3" stroke="#b8862a"/>',
  night: '<path d="M11 2a6 6 0 1 0 3 9A5 5 0 0 1 11 2z" fill="#4f6f9a" stroke="#2a3a5a"/>',
};
const svg = (k) => `<svg viewBox="0 0 16 16">${ICON[k] || ''}</svg>`;
const panelEl = document.getElementById('panel'), PANEL = Q.has('panel') ? flag('panel') : !MANUAL;
let currentBiome = Q.get('biome') || null;
function buildPanel() {
  if (!PANEL) return; panelEl.hidden = false;
  if (innerWidth < 640) panelEl.classList.add('closed');   /* phones: start folded so the panel doesn't cover the scene */
  const VIEWN = Object.keys(VIEWS);
  panelEl.innerHTML = `<header><span>Paper diorama</span><span class="tog">▾</span></header><div class="body">
    <div><div class="lbl">Land (reopens the page)</div><div class="row biomes">${BIOMES.map((b) => `<button tabindex="-1" data-biome="${b}">${svg(b)}${{ farm: 'Farmland', pine: 'Pine wood', snow: 'Snowy hamlet', desert: 'Desert oasis', jungle: 'Rainforest', spring: 'Spring blossom' }[b]}</button>`).join('')}</div></div>
    <div><div class="lbl">Time</div><div class="row"><button tabindex="-1" data-tod="day">${svg('day')}Day</button><button tabindex="-1" data-tod="night">${svg('night')}Night</button></div></div>
    <div><div class="lbl">Weather</div><div class="row">${['auto', ...WEATHERS].map((m) => `<button tabindex="-1" data-weather="${m}">${m}</button>`).join('')}</div></div>
    <div><div class="lbl">Walk and view</div><div class="row"><button tabindex="-1" data-run="1">Run</button>${VIEWN.map((v) => `<button tabindex="-1" data-view="${v}">${v}</button>`).join('')}</div></div></div>
    <div class="credit">Inspired by <a href="https://github.com/xikhar/papertrails" target="_blank" rel="noopener" tabindex="-1">papertrails</a> &amp; <a href="https://github.com/xikhar/papercraft" target="_blank" rel="noopener" tabindex="-1">papercraft</a> by Shikhar</div>`;
  // never take focus, never let a click reach the canvas (click-to-walk) or the window key handlers
  for (const ev of ['pointerdown', 'mousedown', 'touchstart']) panelEl.addEventListener(ev, (e) => { e.stopPropagation(); if (ev !== 'touchstart') e.preventDefault(); }, { passive: ev === 'touchstart' ? true : false });
  panelEl.addEventListener('click', (e) => {
    e.stopPropagation(); const b = e.target.closest('button, header'); if (!b) return; audio.start();
    if (b.tagName === 'HEADER') { panelEl.classList.toggle('closed'); return; }
    if (b.dataset.biome) { const q = new URLSearchParams(location.search); q.set('biome', b.dataset.biome); for (const k of ['start', 'lineup', 'foldtest', 'reel', 'flock', 'bfly', 'pinerain', 'drizzle']) q.delete(k); save.data.pos = null; save.touch(); save.flush(); q.delete('biome'); const rest = q.toString();
      if (rest !== location.search.slice(1)) location.replace(location.pathname + (rest ? '?' + rest : '') + '#' + b.dataset.biome);   /* the land travels in the hash (kept by every host) */
      else { location.hash = b.dataset.biome; location.reload(); }
      return; }
    if (b.dataset.tod) { if ((b.dataset.tod === 'night') !== !!night.target) toggleNight(); }
    if (b.dataset.weather) setWeather(b.dataset.weather);
    if (b.dataset.run) panelRun = !panelRun;
    if (b.dataset.view) view = VIEWS[b.dataset.view];
    panelSync();
  });
  panelSync();
}
function panelSync() {
  if (!PANEL || panelEl.hidden) return;
  const cur = currentBiome || BIOMES[look.w.indexOf(Math.max(...look.w))], vName = Object.keys(VIEWS).find((n) => VIEWS[n] === view);
  for (const b of panelEl.querySelectorAll('button')) {
    const d = b.dataset; b.classList.toggle('on', (d.biome && d.biome === cur) || (d.tod && (d.tod === 'night') === !!night.target) || (d.weather && (d.weather === 'auto' ? autoWeather : !autoWeather && d.weather === life.mode)) || (d.run && panelRun) || (d.view && d.view === vName) || false);
  }
}
addEventListener('keydown', (e) => {
  audio.start(); const k = e.key.toLowerCase(); keys.add(k);
  if (k === 'n') toggleNight();
  if (k === 'h') hud.style.display = hud.style.display === 'none' ? 'block' : 'none';
  if (k === 'v') { const names = Object.keys(VIEWS); view = VIEWS[names[(names.indexOf(Object.keys(VIEWS).find((n) => VIEWS[n] === view)) + 1) % names.length]]; }
  if (k === 'm') audio.state.enabled = !audio.state.enabled;
  if (k === 'r') { if (autoWeather) setWeather('clear'); else if (life.mode === WEATHERS.at(-1)) setWeather('auto'); else setWeather(WEATHERS[(WEATHERS.indexOf(life.mode) + 1) % WEATHERS.length]); hint(`weather: ${autoWeather ? 'auto (follows the land)' : life.mode}`); }   // W walks north, so weather is on R
  if (k === 'v') panelSync();
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));                 // never swallowed
addEventListener('blur', () => keys.clear());
canvas.style.touchAction = 'none';
let activePointer = null;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  audio.start(); if (activePointer !== null) return; activePointer = e.pointerId; canvas.setPointerCapture(e.pointerId);
  const r = canvas.getBoundingClientRect(), ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, camera);
  const t = -ray.ray.origin.y / ray.ray.direction.y; if (t > 0) setTarget(ray.ray.origin.x + ray.ray.direction.x * t, ray.ray.origin.z + ray.ray.direction.z * t);
});
const endPointer = (e) => { if (e.pointerId === activePointer) activePointer = null; };
canvas.addEventListener('pointerup', endPointer); canvas.addEventListener('pointercancel', endPointer);
const marker = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.09, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(PAL.ink), transparent: true, opacity: 0 }));
marker.position.y = 0.006; scene.add(marker);
function setTarget(x, z) {
  P.target = { x, z }; P.route = null; P.stuckT = 0; P.lastD = Infinity; marker.position.x = x; marker.position.z = z; marker.material.opacity = 0.8; marker.userData.t = 0;
  if (lineBlocked(P.x, P.z, x, z) || lineWet(P.x, P.z, x, z)) {   // grid A* when the straight line is blocked or wades (cell 0.2, 12-unit window)
    const C = 0.2, W = 60, ox = P.x - (W * C) / 2, oz = P.z - (W * C) / 2, cell = (v, o) => Math.floor((v - o) / C), wc = (cx, cz) => [ox + (cx + 0.5) * C, oz + (cz + 0.5) * C];
    // water costs WATER_COST x a dry step, so a bridge within a few units wins, a far one does not (wading stays possible)
    const path = costAStar(W, W, (cx, cz) => { const [px, pz] = wc(cx, cz); return world.blocked(px, pz, 0.11) ? Infinity : world.wetAt(px, pz) ? WATER_COST : 1; }, [cell(P.x, ox), cell(P.z, oz)], [Math.max(0, Math.min(W - 1, cell(x, ox))), Math.max(0, Math.min(W - 1, cell(z, oz)))]);
    if (path) { const pts = stringPull(path, (a, b) => { const [ax, az] = wc(...a), [bx, bz] = wc(...b); return !lineBlocked(ax, az, bx, bz) && !lineWet(ax, az, bx, bz); });   /* never shortcut into water */ P.route = pts.map(([cx, cz]) => { const [px, pz] = wc(cx, cz); return { x: px, z: pz }; }); P.route.push({ x, z }); }
  }
}
const WATER_COST = 8;
function lineBlocked(x0, z0, x1, z1) { const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.1); for (let i = 1; i <= n; i++) if (world.blocked(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, 0.11)) return true; return false; }
function lineWet(x0, z0, x1, z1) { const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.1); for (let i = 0; i <= n; i++) { const px = x0 + ((x1 - x0) * i) / n, pz = z0 + ((z1 - z0) * i) / n; if (world.wetAt(px, pz)) return true; } return false; }
/** A* over a grid with per-cell cost (Infinity = blocked); 8-neighbour, no corner cutting. The template's gridAStar only
 *  takes open / closed, so water could not be "allowed but expensive" (proposed for scenewright-gameplay game-core.js). */
function costAStar(w, h, cost, [sx, sz], [gx, gz]) {
  const N = w * h, idx = (x, z) => z * w + x, inside = (x, z) => x >= 0 && z >= 0 && x < w && z < h;
  if (!inside(sx, sz) || !inside(gx, gz)) return null;
  const cc = new Float32Array(N).fill(-1), g = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), done = new Uint8Array(N), heap = [];
  const C = (x, z) => { const i = idx(x, z); if (cc[i] < 0) cc[i] = Math.min(1e9, cost(x, z)); return cc[i]; };
  const push = (f, i) => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= f) break; [heap[k], heap[p]] = [heap[p], heap[k]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= heap[k][0]) break; [heap[k], heap[c]] = [heap[c], heap[k]]; k = c; } } return top; };
  const hd = (x, z) => Math.hypot(x - gx, z - gz), s0 = idx(sx, sz), goal = idx(gx, gz); g[s0] = 0; push(hd(sx, sz), s0);
  let near = s0, nearH = hd(sx, sz);
  const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  while (heap.length) {
    const [, i] = pop(); if (done[i]) continue; done[i] = 1; if (i === goal) { near = goal; break; }
    const x = i % w, z = (i / w) | 0, hh = hd(x, z); if (hh < nearH) { nearH = hh; near = i; }
    for (let k = 0; k < 8; k++) {
      const nx = x + NB[k][0], nz = z + NB[k][1]; if (!inside(nx, nz)) continue; const j = idx(nx, nz), cj = C(nx, nz); if (done[j] || cj >= 1e9) continue;
      if (k >= 4 && (C(nx, z) >= 1e9 || C(x, nz) >= 1e9)) continue;
      const ng = g[i] + (k >= 4 ? Math.SQRT2 : 1) * cj; if (ng >= g[j]) continue; g[j] = ng; from[j] = i; push(ng + hd(nx, nz), j);
    }
  }
  if (near === s0) return null;
  const out = []; for (let i = near; i >= 0; i = from[i]) out.push([i % w, (i / w) | 0]); return out.reverse();
}

// scripted walk for ?manual / reviews (goes through the same steering as the keys): east, then north-east
// ?reel=turn walks north, east, south, west for 3 s each (back, right profile, face, left profile at t 2.5, 5.5, 8.5, 11.5 s)
const REELS = { tour: [[1, 0, 6], [0.7, -0.7, 5], [0, -1, 4], [-0.8, -0.6, 5]], turn: [[0, -1, 3], [1, 0, 3], [0, 1, 3], [-1, 0, 3]], spin: [[0, -1, 0.8], [1, 0, 0.8], [0, 1, 0.8], [-1, 0, 0.8]], north: [[0, -1, 30]] };
const REEL = REELS[Q.get('reel')] || REELS.tour;
function reelDir(t) {
  if (LINEUP || FOLDTEST || START === 'village') return [0, 0];   // ?start=village: stand on a village road (round 8: street lamps)
  if (START === 'pond') return t < 1.8 ? [0, -1] : t < 4.6 ? [1, 0] : [0, 0];   // wade into the pond (round 4b), then across it: bank ducks slide in, floaters glide away
  if (START_DIR) return t < 5.5 ? toWorldDir(START_DIR[0], START_DIR[1], false) : [0, 0];   // wade across the river   // ?start=river|pond: cross the river / walk up to the pond
  let acc = 0; for (const [x, z, d] of REEL) { if (t < acc + d) return toWorldDir(x, z); acc += d; } return [0, 0];
}
/** Input is screen-relative (W = up the screen), the camera looks along CAM_YAW. world = false keeps world axes. */
function toWorldDir(x, z, screen = true) { if (!screen) return [x, z]; const c = Math.cos(CAM_YAW), s = Math.sin(CAM_YAW); return [x * c + z * s, -x * s + z * c]; }

// calm stroll: 0.7 u/s = 1.4 H/s, stride 0.26 => 2.7 steps/s (round 2: 0.95 u/s at 0.16 => 5.9 steps/s, a marionette churn)
const SPEED = 1.0, RUN = 1.8,   // round 5 (user: faster): 1.0 u/s = 1.6 H/s, ~0.63 tiles/s (papertrails ~0.58); stride 0.32 keeps ~3.1 steps/s
  ACC = 7, FAN = [0, 0.6, -0.6, 1.05, -1.05, 1.45, -1.45];
let panelRun = false;   // round 9: the control panel's Run toggle
const WADE = 0.5, SINK = 0.055;   // rivers (round 4) and ponds (round 4b) are wadeable (user): half speed, the puppet sinks so the page cuts its legs (a waterline)
let simT = 0, lastSteps = [];
function wishDir() {
  if (MANUAL && LINEUP) return [0, 0];   // round 8b: the lineup review stands still next to its row
  if (MANUAL) return reelDir(simT);
  let x = 0, z = 0;
  if (keys.has('a') || keys.has('arrowleft')) x -= 1; if (keys.has('d') || keys.has('arrowright')) x += 1;
  if (keys.has('w') || keys.has('arrowup')) z -= 1; if (keys.has('s') || keys.has('arrowdown')) z += 1;
  if (x || z) { P.target = null; P.route = null; marker.material.opacity = 0; const l = Math.hypot(x, z); return toWorldDir(x / l, z / l); }
  if (P.target) {
    const goal = P.route?.length ? P.route[0] : P.target, dx = goal.x - P.x, dz = goal.z - P.z, d = Math.hypot(dx, dz);
    if (d < 0.08) { if (P.route?.length) P.route.shift(); else { P.target = null; marker.material.opacity = 0; } return [0, 0]; }
    return [dx / d, dz / d];
  }
  return [0, 0];
}
function simStep(h) {
  simT += h;
  const surf = world.surfaceAt(P.x, P.z), wading = surf === 'river' || surf === 'pond';
  P.wade += ((wading ? 1 : 0) - P.wade) * Math.min(1, h / 0.22);                     // sink in over ~0.2 s
  const [wx, wz] = wishDir(), sp0 = SPEED * (keys.has('shift') !== panelRun ? RUN : 1) * (wading ? WADE : 1), tvx = wx * sp0, tvz = wz * sp0;   // panel Run toggle; Shift inverts it
  const dvx = tvx - P.vx, dvz = tvz - P.vz, dl = Math.hypot(dvx, dvz), m = Math.min(dl, ACC * h);
  const ax = dl > 1e-6 ? (dvx / dl) * m / h : 0, az = dl > 1e-6 ? (dvz / dl) * m / h : 0;
  P.vx += ax * h; P.vz += az * h;
  let moved = 0; const sp = Math.hypot(P.vx, P.vz);
  if (sp > 1e-4) {             // slide along obstacles: a fan of angles, keeping at least 60 % of speed
    const a0 = Math.atan2(P.vz, P.vx);
    for (const off of FAN) {
      const k = off === 0 ? 1 : Math.max(0.6, Math.cos(off)), nx = P.x + Math.cos(a0 + off) * sp * k * h, nz = P.z + Math.sin(a0 + off) * sp * k * h;
      if (!world.blocked(nx, nz, 0.1)) { moved = Math.hypot(nx - P.x, nz - P.z); P.x = nx; P.z = nz; break; }
    }
    if (!moved) { P.vx *= 0.5; P.vz *= 0.5; }
  }
  if (P.target) { const d = Math.hypot(P.target.x - P.x, P.target.z - P.z); if (d > P.lastD - 0.002) P.stuckT += h; else P.stuckT = 0; P.lastD = d; if (P.stuckT > 1.0) { P.target = null; P.route = null; marker.material.opacity = 0; } }
  const steps = trav.update(h, moved, Math.hypot(P.vx, P.vz), ax, az, U.uNight.value, P.vx, P.vz);
  for (const s of steps) {
    lastSteps.push(s); const pan = (P.x - follow.focus.x) / 3;
    if (wading) {                                                                     // a ripple ring from the foot that landed + a slosh
      const c = Math.cos(trav.st.heading), sn = Math.sin(trav.st.heading), side = s === 'L' ? -1 : 1;
      spawnRipple(P.x + c * side * 0.045 + sn * 0.05, P.z - sn * side * 0.045 + c * 0.05); audio.wade(0.9, pan); stats.wadeSteps++;
    } else { audio.step(world.onBridge(P.x, P.z) ? 1.2 : surf === 'ice' ? 0.55 : 0.8, pan);   // ice: a quieter, harder step
      if (surf === 'ground' && look.w[2] > 0.5) { const c = Math.cos(trav.st.heading), sn = Math.sin(trav.st.heading), side = s === 'L' ? -1 : 1; spawnPrint(P.x + c * side * 0.05, P.z - sn * side * 0.05, trav.st.heading); }   // round 7: footprints in snow
    }
    bus.emit('player:step', { side: s, surface: surf });
  }
  if (wading) { P.idleRip -= h; if (P.idleRip <= 0) { spawnRipple(P.x, P.z, 0.42); P.idleRip = 0.9; } } else P.idleRip = 0;   // a slow ring around the legs while standing in water
  if (FOLDTEST) world.foldTest(P.x, P.z, simT % 6 >= 3);   // ?foldtest=1: the nearest cottage folds flat at 3 s, rises at 6 s, ...
  world.update(h, simT, P.x, P.z, P.vx, P.vz, (st, g) => audio.flap(g, ((st.wx + 0.5) * T - P.x) / 4, `tile:${st.wx}:${st.wz}`));
  creatures.update(h, P.x, P.z, U.uNight.value);
  scraps.update(h, simT, P.x, P.z, 0.6);
  { const tw = biomes.weights(P.x / T, P.z / T); for (let b = 0; b < NB; b++) look.w[b] += (tw[b] - look.w[b]) * Math.min(1, h / 1.5); }   // looks cross-fade over ~1.5 s
  if (autoWeather) {
    // snow in the snowy hamlet; round 8 (user: "now and then rain in the pine wood"): showers on a seeded schedule, ~40 s of
    // rain in about half of the 80 s windows, only while the pine wood dominates (?pinerain=1 starts in a shower)
    const sn = look.w[2], pn = look.w[1], win = Math.floor(simT / 80), wet = (PINERAIN && simT < 40) || ((hash2(win, 7, SEED) >>> 0) % 100 < 50 && simT % 80 < 40);
    // round 9: warm tropical showers in the rainforest (~35 s of rain in 40 % of the 70 s windows); in the spring wood a light
    // drizzle in ~60 % of the 50 s windows (25 s each, user: "frequent light spring rain"), blossom petals in the air otherwise
    const jn = look.w[4], spn = look.w[5], jw = Math.floor(simT / 70), jwet = (hash2(jw, 9, SEED) >>> 0) % 100 < 40 && simT % 70 >= 35;   // showers in the second half of a window: a visit starts dry
    const sw = Math.floor(simT / 50), swet = (flag('drizzle') && simT < 25) || ((hash2(sw, 13, SEED) >>> 0) % 100 < 60 && simT % 50 >= 25);
    let want = sn > 0.6 ? 'snow' : pn > 0.6 && wet ? 'rain' : (life.mode === 'snow' && sn > 0.4) || (life.mode === 'rain' && pn > 0.4 && wet) ? life.mode : 'clear';
    if (jn > 0.6) want = jwet ? 'rain' : 'clear'; else if (life.mode === 'rain' && jn > 0.4 && jwet) want = 'rain';
    if (spn > 0.6) want = swet ? 'drizzle' : 'petals'; else if ((life.mode === 'drizzle' || life.mode === 'petals') && spn > 0.4) want = life.mode;
    if (want !== life.mode) life.setMode(want);
  }
  night.k += (night.target - night.k) * Math.min(1, h / 0.5); applyNight(night.k);
}

// ---------------------------------------------------------------- day / night (two looks blended by one factor)
const night = { k: 0, target: (flag('night') || save.data.night) ? 1 : 0 };
// the day look is blended from the biome looks by the (smoothed) weights at the traveller (variants.md §12)
const look = { w: [1, 0, 0, 0, 0, 0] };
const DAY = { key: [new THREE.Color(0xfff0d8), 1.9], fill: 0.55, hemi: [new THREE.Color(0xffe9cc), new THREE.Color(0xb08a52), 0.72], leak: new THREE.Color(0.66, 0.44, 0.28), back: 0.3, wrap: 0.3, exp: 0.8 };
// night (round 5, after papertrails' NIGHT_BASE: a blue moon key carries the shapes, dark navy ambient, the world fades
// to a navy surround, warm light only at the practicals; their night exposure is 1.16x their day, ours was 2.1x)
// round 6 (critics r5: "a flat blue filter, milky lavender ground, no warm pools"): a weaker, less saturated moon,
// less ambient, deep blue-violet desaturated shadows, warmth from wider pools (papertrails' night reads warmer than ours)
const NGT = { key: [new THREE.Color(0xa4b4d4), 0.82], fill: 0.06, fillC: new THREE.Color(0x4a5280), hemi: [new THREE.Color(0x4a5584), new THREE.Color(0x1c1a30), 0.88], leak: new THREE.Color(0.07, 0.065, 0.13), back: 0.1, wrap: 0.42, exp: 1.55,
  backTint: new THREE.Color(0.55, 0.6, 0.75), fade: 0.85, pools: 1.6 };
const DAY_FILL = new THREE.Color(0xfff6ea), DAY_BACK = new THREE.Color(1.0, 0.72, 0.45), NIGHT_FADE = U.uFadeCol.value.clone();
const _c = new THREE.Color();
const _lk = new THREE.Color(), _ls = new THREE.Color(), _lg = new THREE.Color(), _ll = new THREE.Color(), _lt = new THREE.Color();
function applyNight(k) {
  const w = look.w;
  DAY.key[0].copy(blendColor(w, 'key', _lk)); DAY.key[1] = blendNum(w, 'k'); DAY.hemi[0].copy(blendColor(w, 'sky', _ls)); DAY.hemi[1].copy(blendColor(w, 'gnd', _lg));
  DAY.leak.copy(blendColor(w, 'leak', _ll)); DAY.exp = blendNum(w, 'exp'); post.mat.uniforms.uTint.value.copy(blendColor(w, 'tint', _lt));
  U.uNight.value = k;
  key.color.lerpColors(DAY.key[0], NGT.key[0], k); key.intensity = DAY.key[1] + (NGT.key[1] - DAY.key[1]) * k;
  fill.intensity = DIAG === 'key' ? 0 : DAY.fill + (NGT.fill - DAY.fill) * k; fill.color.lerpColors(DAY_FILL, NGT.fillC, k);
  U.uBackTint.value.lerpColors(DAY_BACK, NGT.backTint, k); U.uFade.value.z = NGT.fade * k; U.uPoolK.value = NGT.pools * k;
  hemi.color.lerpColors(DAY.hemi[0], NGT.hemi[0], k); hemi.groundColor.lerpColors(DAY.hemi[1], NGT.hemi[1], k);
  hemi.intensity = DIAG === 'key' ? 0 : DAY.hemi[2] + (NGT.hemi[2] - DAY.hemi[2]) * k;
  if (life.mode === 'rain' || life.mode === 'snow') { key.intensity *= 0.72; hemi.intensity *= 1.1; }   // overcast: softer key, more sky
  U.uLeak.value.copy(_c.lerpColors(DAY.leak, NGT.leak, k)); if (DIAG === 'key') U.uLeak.value.setRGB(0, 0, 0);
  U.uBack.value = DAY.back + (NGT.back - DAY.back) * k; U.uWrap.value = DAY.wrap + (NGT.wrap - DAY.wrap) * k;
  // per-biome night (papertrails GRADE.snow.night: less sky, lower exposure, so snow does not glow)
  const snowN = w[2] * k; hemi.intensity *= 1 - 0.25 * snowN; key.intensity *= 1 - 0.1 * snowN;   // round 6: the dark night page already keeps snow from glowing
  // round 9: the rainforest night is very dark and mysterious (no lamps: moonlight, fireflies, owls' eyes); by day its
  // distance dissolves into a pale green mist (the night fade's machinery, coloured by day)
  const jn = w[4] * k; hemi.intensity *= 1 + 0.35 * jn; key.intensity *= 1 + 0.1 * jn;   // the dark humus page swallows light: a moonlit-mist fill keeps it readable (pass 1 -35 % read near black: median 0.05)
  post.mat.uniforms.uExposure.value = (DAY.exp + (NGT.exp - DAY.exp) * k) * (1 - 0.1 * snowN);
  const mist = blendNum(w, 'mist') * (1 - k); U.uFade.value.z = Math.max(NGT.fade * k, mist); U.uFadeCol.value.copy(_c.setRGB(0.74, 0.8, 0.66).lerp(NIGHT_FADE, Math.min(1, k * 1.6)));
  audio.setNight(k);
}

// ---------------------------------------------------------------- frame
const hud = document.getElementById('hud'); hud.style.display = flag('hud') ? 'block' : 'none';
const hintEl = document.getElementById('hint'); let hintT = 0;
function hint(s) { if (MANUAL) return; hintEl.textContent = s; hintEl.style.opacity = 1; hintT = 2.5; }
const frameTimes = []; let longest = 0, hitches = 0, frameNo = 0;
let poolT = 0;
const _sd = new THREE.Vector3(), _sr = new THREE.Vector3(), _su = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
function place(dt) {
  const f = follow.update(dt, { x: P.x, y: 0, z: P.z }, { x: P.vx, y: 0, z: P.vz });
  const tgt = sight.update(dt, blockedCount);
  const a = smoothDamp(camOff.pitch, tgt.pitch, camOff.vp, 0.8, dt); camOff.pitch = a.value; camOff.vp = a.vel;
  const b = smoothDamp(camOff.yaw, tgt.yaw, camOff.vy, 0.8, dt); camOff.yaw = b.value; camOff.vy = b.vel;
  camera.position.copy(camPose(f, camOff)); camera.lookAt(f.x, 0.18, f.z);
  const sun = new THREE.Vector3(-5.5, 8.5, 4.2).applyAxisAngle(new THREE.Vector3(0, 1, 0), CAM_YAW);   // key ~51° up, ~55° off the camera axis
  // round 7 (flicker): snap the shadow camera to whole shadow-map texels IN LIGHT SPACE (the old snap stepped world x/z by
  // 14/size while a texel is 20/size, so shadow edges crawled as the camera followed the walker; scenewright-lighting shadows.md)
  { const tex = (SC.right - SC.left) / q.shadow, zl = _sd.copy(sun).normalize(), rl = _sr.crossVectors(_up, zl).normalize(), ul = _su.crossVectors(zl, rl);
    const fx = f.x, fz = f.z, a = fx * rl.x + fz * rl.z, b = fx * ul.x + fz * ul.z, c = fx * zl.x + fz * zl.z;
    const ra = Math.round(a / tex) * tex, ub = Math.round(b / tex) * tex;
    key.target.position.set(rl.x * ra + ul.x * ub + zl.x * c, rl.y * ra + ul.y * ub + zl.y * c, rl.z * ra + ul.z * ub + zl.z * c); }
  key.position.copy(key.target.position).add(sun); key.target.updateMatrixWorld();
  fill.position.copy(camera.position); fill.target.position.set(f.x, 0, f.z); fill.target.updateMatrixWorld();
  ground.position.set(Math.round(f.x / 4) * 4, 0, Math.round(f.z / 4) * 4);
  trav.root.position.set(P.x, 0.004 - SINK * P.wade, P.z);          // wading: the page hides the lower legs (waterline)
  biomes.centre(f.x / T, f.z / T, T, U); updateRipples(dt); updatePrints(dt);
  U.uTime.value = simT;
  const wetNow = life.mode === 'rain' || life.mode === 'drizzle';
  updateSplashes(dt, f.x, f.z - 0.8, life.mode === 'rain' ? 320 : life.mode === 'drizzle' ? 90 : 0);   /* round 9b: drops landing per second in the frame area (rings on water, crowns on 40 % of the dry ones) */
  life.details(simT, world.chimneys(P.x, P.z, U.uNight.value), U.uNight.value, f.x, f.z, U.uNight.value * Math.min(1, look.w[0] + look.w[1] + look.w[4]) * (wetNow ? 0 : 1));   // fireflies: farm, pine, rainforest; not in the rain
  life.night(simT, f.x, f.z, U.uNight.value * look.w[4]);   // round 9: bats over the rainforest at night
  audio.setBiome(look.w, wetNow);   // round 9: biome voices (spring birdsong, jungle calls and insects, owls at night)
  drift.update(dt, simT, P.x, P.z, U.uNight.value, wetNow);   // round 7: chimney smoke, fireflies; round 9: butterflies stay in when it rains
  life.update(simT, f.x, f.z, U.uNight.value, 1 / Math.tan(THREE.MathUtils.degToRad(view.pitch) + camOff.pitch));
  post.mat.uniforms.uFocusDepth.value = camera.position.distanceTo(new THREE.Vector3(P.x, 0.25, P.z));
  post.mat.uniforms.uKDepth.value = Math.tan(THREE.MathUtils.degToRad(view.pitch)) / THREE.MathUtils.degToRad(camera.fov);
  post.mat.uniforms.uDiagCoc.value = DIAG === 'coc' ? 1 : 0;
  marker.userData.t = (marker.userData.t || 0) + dt; if (!P.target) marker.material.opacity = Math.max(0, marker.material.opacity - dt / 0.9);
  updatePools(dt);
}
// night light pools (round 7, user: "the light on the hero flickers while walking"): the lantern is its own light, at the
// lantern's world position every frame (pendulum swing included); lamps and lit cottages fade in and out over ~0.5 s when
// the nearest set changes (hysteresis: a source keeps its slot while it fades), instead of being re-sorted every 8 frames
const pools = new Map(), _lp = new THREE.Vector3();
function updatePools(dt) {
  trav.lamp.getWorldPosition(_lp); U.uLantern.value.set(_lp.x, _lp.y, _lp.z, 0.85);
  if (U.uNight.value <= 0.01) { if (pools.size) { pools.clear(); for (const v of U.uPools.value) v.set(0, 0, 0, 0); } return; }
  if (poolT++ % 4 === 0) { const want = new Set(); for (const s of world.lightSources(P.x, P.z, 12)) { const k = s.x.toFixed(2) + ',' + s.z.toFixed(2); want.add(k); if (!pools.has(k)) pools.set(k, { ...s, w: 0, on: true }); } for (const [k, e] of pools) e.on = want.has(k); }
  for (const [k, e] of pools) { e.w = Math.min(1, Math.max(0, e.w + (e.on ? 1 : -1) * dt / 0.5)); if (!e.on && e.w <= 0) pools.delete(k); }
  const live = [...pools.values()].sort((a, b) => b.w * b.k - a.w * a.k).slice(0, 12);
  for (let i = 0; i < 12; i++) { const e = live[i], w = e ? e.w * e.w * (3 - 2 * e.w) : 0; U.uPools.value[i].set(e ? e.x : 0, e ? e.z : 0, e ? e.r : 0, e ? e.k * w : 0); }
}
let sceneInfo = { calls: 0, triangles: 0 };
function draw() {
  U.uFadeC.value.set(P.x, P.z);
  U.uSightA.value.copy(camera.position); U.uSightB.value.set(P.x, (P.y || 0) + 0.55 * HERO_H, P.z);
  drawReflection(); const rCalls = reflStats.on ? reflStats.calls : 0;
  renderer.setRenderTarget(rt); renderer.render(scene, camera); sceneInfo = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, reflection: rCalls };
  renderer.setRenderTarget(null); post.mat.uniforms.uFrame.value = frameNo++ % 64; renderer.render(post.scene, post.cam);
}
const stepper = fixedStepper(1 / 120, 8);
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  if (MANUAL) return;
  const dt = clampDt((now - last) / 1000); last = now;
  try { stepper.step(dt, simStep); } catch (e) { errors.push('sim: ' + e.message); }
  try { place(dt); draw(); } catch (e) { errors.push('render: ' + e.message); }
  frameTimes.push(dt); if (frameTimes.length > 240) frameTimes.shift(); longest = Math.max(longest, dt); if (dt > 0.1) hitches++;
  if (hintT > 0) { hintT -= dt; if (hintT <= 0) hintEl.style.opacity = 0; }
  if (frameNo % 30 === 0) panelSync();
  if (hud.style.display !== 'none' && frameNo % 15 === 0) {
    const s = [...frameTimes].sort((a, b) => a - b), avg = s.reduce((a, b) => a + b, 0) / s.length, p95 = s[Math.floor(s.length * 0.95)] || 0, info = sceneInfo;
    hud.textContent = `fps ${(1 / avg).toFixed(0)}  p95 ${(p95 * 1000).toFixed(1)} ms  max ${(longest * 1000).toFixed(0)} ms  hitches ${hitches}\n${rt.width}x${rt.height} q=${qName} (locked)  calls ${info.calls}  tris ${info.triangles}\nbiome ${BIOMES[look.w.indexOf(Math.max(...look.w))]}  tiles ${world.tiles.size}  creatures ${creatures.all.length}  weather ${life.mode}${autoWeather ? ' (auto)' : ''}  birds ${life.stats.birds}  scraps ${save.data.count}  seed ${SEED_STR}`;
  }
}

// ---------------------------------------------------------------- contract
function resetSim() {
  world.reset(); pools.clear(); creatures.reset(); drift.reset(); scraps.reset(); trav.reset(); life.reset?.(); simT = 0; lastSteps = []; resetPlayer(); stepper.reset(); stats.wadeSteps = 0;
  for (const r of rip) r.t = 99; for (const f of fp) f.t = 99;
  night.k = night.target; applyNight(night.k); invariants.length = 0;
}
window.__renderAt = async (t, warm = 3) => {
  resetSim(); const h = 1 / 120;
  while (simT < t - 1e-9) { simStep(h); if (Math.round(simT / h) % 2 === 0) place(2 * h); }
  for (let i = 0; i < warm; i++) { place(1 / 60); draw(); }
  place(1 / 60); draw(); await new Promise((r) => requestAnimationFrame(() => r()));
};
window.__dbg = { U, world, life, scene, camera, P, drift, reflRT, renderer, mirrorCam, reflStats,
  reflProbe() { const w = reflRT.width, h = reflRT.height, b = new Uint16Array(w * h * 4); renderer.readRenderTargetPixels(reflRT, 0, 0, w, h, b); let n = 0, sx = 0, sy = 0; for (let i = 0; i < w * h; i++) if (b[i * 4 + 3] > 0) { n++; sx += i % w; sy += Math.floor(i / w); } return { w, h, covered: n, cx: n ? sx / n / w : null, cy: n ? sy / n / h : null }; } };   // review / debugging handle   // review / debugging handle
window.__setView = (n) => { if (VIEWS[n]) view = VIEWS[n]; };
let cardStats = null;
window.__check = () => {
  const info = renderer.info;
  return {
    errors: [...errors], overlaps: [], fuzz: [],
    info: { render: { calls: sceneInfo.calls + 1, triangles: sceneInfo.triangles + 2, programs: info.programs?.length }, seed: SEED_STR, quality: qName, patch: PATCH_OK, tiles: world.tiles.size, world: world.stats, wfc: world.wfc.stats },
    cards: CHECK ? (cardStats ??= world.cardCheck(-16, -16, 32)) : null, life: { weather: life.mode, auto: autoWeather, ...life.stats }, water: (() => { let lamps = 0, street = 0, reeds = 0, wetReeds = 0; for (const st of world.tiles.values()) for (const p of st.pieces) { if (p.kind === 'lamp') { lamps++; if (p.street) street++; } if (p.kind === 'reeds') { reeds++; if (world.wetAt(p.x, p.z)) wetReeds++; } } return { ...drift.stats, reflection: { ...reflStats }, lamps, streetLamps: street, jungleLamps: [...world.tiles.values()].reduce((n, st) => n + (st.biome === 4 ? st.pieces.filter((p) => p.kind === 'lamp').length : 0), 0), jungleHouses: [...world.tiles.values()].reduce((n, st) => n + (st.biome === 4 ? st.pieces.filter((p) => p.box).length : 0), 0), reeds, reedsInWater: wetReeds, pinerain: life.mode === 'rain' && look.w[1] > 0.6 }; })(),
    biome: { weights: look.w.map((v) => +v.toFixed(3)), at: BIOMES[biomes.at(P.x / T, P.z / T)], surface: world.surfaceAt(P.x, P.z), wade: +P.wade.toFixed(2), wadeSteps: stats.wadeSteps, ripples: ripLive, splashes: splLive,
      clashes: CHECK ? biomes.clashes() : null, ducks: creatures.all.filter((c) => c.kind === 'duck').map((c) => c.mode).join(','), visibleByKind: creatures.all.reduce((o, c) => { if (c.m.visible && c.pop > 0) o[c.kind] = (o[c.kind] || 0) + 1; return o; }, {}) /* round 8b: sheep and chickens must be 0 at night */, live: world.batches.map((b) => b.live) }, traveller: { heading: +trav.st.heading.toFixed(3), cadence: trav.st.gait.stepCount },
    gameplay: { invariants: [...invariants], save: { key: save.key, status: save.status, persist: save.persist, count: save.data.count }, player: { x: +P.x.toFixed(2), z: +P.z.toFixed(2) }, creatures: creatures.all.length, steps: lastSteps.length, audio: audio.stats() },
  };
};
addEventListener('pagehide', () => { save.data.pos = [P.x, P.z]; save.touch(); save.flush(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { save.data.pos = [P.x, P.z]; save.touch(); save.flush(); } });

// warm-up: compile every program before the first frame (perf.md §9), with the night look too
resetSim();
for (let i = 0; i < 240; i++) simStep(1 / 120);     // let the first tiles rise before showing the page
place(1 / 60);
try { renderer.compile(scene, camera); } catch (e) { errors.push('compile: ' + e.message); }
// ?lineup=1 (review aid, round 4b): one of each kind of the start biome stands in a row beside the hero, so sizes can be
// judged against him in one frame (the ratio table RATIO in world.js)
if (LINEUP) {
  const LINE = { farm: ['tree', 'house', 'bush', 'bench', 'lamp', 'sheep0', 'hen0', 'rooster0', 'barrel'], pine: ['pine3', 'birch', 'fox0', 'mushroom2', 'woodpile', 'fern'],
    snow: ['snowpine', 'house_snow', 'snowman', 'sled', 'hare0', 'snowbush'], desert: ['palm', 'cactus', 'house_adobe', 'camel0', 'duck0', 'cactus2'],
    jungle: ['jgiant', 'banana', 'parrot0', 'toucan0', 'owl0', 'frog0', 'monstera', 'heliconia', 'treefern'], spring: ['cherry', 'house', 'magnolia', 'rabbit0', 'songbird0', 'sheep0', 'tulips', 'spbush'] }[BIOMES[Math.max(0, START_BIOME)]];
  const c = Math.cos(CAM_YAW), sn = Math.sin(CAM_YAW), edge = [0.22, 0.22];   // next free distance right / left of the hero
  for (const [n, name] of LINE.entries()) {
    const kind = name.replace(/0$/, ''), isHouse = kind.startsWith('house'), h = hOf(isHouse ? 'house' : BIOMES[START_BIOME] === 'spring' && kind === 'sheep' ? 'lamb' : kind);   // the spring lineup's sheep print is the lamb
    const geo = isHouse ? houseGeo(kind) : cardGeoOf(name, h), m = new THREE.Mesh(geo, cardMat); m.castShadow = m.receiveShadow = true;
    geo.computeBoundingBox(); const w = geo.boundingBox.max.x - geo.boundingBox.min.x, k = n % 2, d = (edge[k] + w / 2) * (k ? -1 : 1); edge[k] += w + 0.12;
    m.position.set(P.x + c * d, 0, P.z - sn * d); m.rotation.y = CAM_YAW; scene.add(m);   // a row across the screen through the hero
  }
}
draw();
window.__ready = true;
document.getElementById('loading').style.display = 'none';
if (!MANUAL) hint('WASD / arrows or tap to walk  ·  Shift run  ·  N night  ·  R weather  ·  V view  ·  M sound  ·  H HUD  ·  panel top right');
buildPanel();
requestAnimationFrame(frame);
