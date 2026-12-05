// lookdev.js — the scenewright-materials lookdev room. New code written for scenewright, free to use.
// Shows materials under the THREE FIXED STANDARD RIGS of scenewright-lighting (scenewright-lighting/references/rigs.md §6), with the same camera
// angles and sample objects, so every material is judged under the same conditions and material faults do not mix with
// lighting faults. Lights are built with the scenewright-lighting helpers (light-units.js, lighting-rig.js); no new light conventions here.
//
// URL parameters (scenewright-director contract, conventions.md):
//   ?lib=./my-materials.js   material module to test (format at the end of this file); empty = built-in set
//   ?mat=<name>              material shown (default: the first)     ?ab=<nameA>,<nameB>  two materials side by side, same light
//   ?rig=studio|outdoor|back ?zoom=0..3 (room, sample, detail, surface)    ?spin=0|1 turntable (0.04 Hz)
//   ?q=low|med|high          bake texture size     ?seed=<n>   ?wear=<0..1>  (passed to the library)
//   ?clay=1  ?hud=1  ?check=1  ?manual=1 (+ window.__renderAt(t) — turntable angle = 0.04 Hz × t)
//   ?debug=albedo|rough|metal|ao|normal  per-channel views (raw values, no tone mapping): check the mechanism, not just
//                            the pretty image — does roughness vary, are the masks in the right place
//   ?shadow=pcf|bake         shadows: PCF (default, light profile) | baked soft softbox shadow on floor and wall (studio,
//                            showcase; the object stays still and the "turntable" becomes a camera orbit so baked shadows stay right)
// Shadows per scenewright-lighting/references/shadows.md §1: lights do not move while accumulating (shadow shapes must not change with the camera).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as U from 'tb-lighting/light-units.js';
import * as R from 'tb-lighting/lighting-rig.js';
import * as PV from 'tb-materials/physical-values.js';
import { PBRBaker, EXAMPLES, scaleUV } from 'tb-materials/pbr-bake.js';

const q = new URLSearchParams(location.search);
const RIG = ['studio', 'outdoor', 'back'].includes(q.get('rig')) ? q.get('rig') : 'studio';
const MANUAL = q.get('manual') === '1';
const SPIN = !MANUAL && q.get('spin') !== '0';
const SPIN_HZ = 0.04;
const BAKE = RIG === 'studio' && q.get('shadow') === 'bake';
const DEBUG = ['albedo', 'rough', 'metal', 'ao', 'normal'].includes(q.get('debug')) ? q.get('debug') : null;

// Per-channel debug material: albedo (sRGB encoded so colours look right), roughness / metalness / AO (raw 0–1 values as
// grey levels), normal (MeshNormalMaterial with the normal map). Materials without a map show their scalar value.
function debugMaterial(m, mode) {
  if (mode === 'normal') return new THREE.MeshNormalMaterial({ normalMap: m.normalMap ?? null, normalScale: m.normalScale ?? new THREE.Vector2(1, 1) });
  const map = { albedo: m.map, ao: m.aoMap, rough: m.roughnessMap, metal: m.metalnessMap }[mode] ?? null;
  const ch = { albedo: -1, ao: 0, rough: 1, metal: 2 }[mode];
  const scalar = mode === 'rough' ? m.roughness ?? 1 : mode === 'metal' ? m.metalness ?? 0 : 1;
  return new THREE.ShaderMaterial({
    uniforms: { tMap: { value: map }, uHas: { value: map ? 1 : 0 }, uCh: { value: ch }, uScalar: { value: scalar }, uCol: { value: (m.color ?? new THREE.Color(1, 1, 1)).clone() } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tMap; uniform float uHas, uCh, uScalar; uniform vec3 uCol; varying vec2 vUv;
      void main(){
        vec4 t = uHas > 0.5 ? texture2D(tMap, vUv) : vec4(1.0);
        if (uCh < 0.0) { gl_FragColor = vec4(uHas > 0.5 ? t.rgb * uCol : uCol, 1.0);
          #include <colorspace_fragment>
          return; }
        float v = uCh < 0.5 ? t.r : (uCh < 1.5 ? t.g : t.b);
        gl_FragColor = vec4(vec3((uHas > 0.5 ? v : 1.0) * uScalar), 1.0);
      }`,
  });
}
if (BAKE) R.installShadowBake(THREE);
const errors = [];
const t0 = performance.now();
let loadMaxFrame = 0, lastFrameT = t0, ready = false;
addEventListener('error', (e) => errors.length < 20 && errors.push(String(e.message)));
addEventListener('unhandledrejection', (e) => errors.length < 20 && errors.push(String(e.reason?.message ?? e.reason)));

// ---------------------------------------------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.002, 40);

// ---------------------------------------------------------------------------------------------------------------
// The three standard rigs (rigs.md §6). Objects sit around the origin, floor at y = 0, camera looking from +Z.
// ---------------------------------------------------------------------------------------------------------------
const CENTER = new THREE.Vector3(0, 0.1, 0);
const gridTexture = (base, line) => {
  // backdrop with thin grid lines to show refraction bending (glass, liquids); dark lines, low coverage so the backdrop stays ≈ base
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const s = (v) => Math.round(U.linearToSrgb(v) * 255);
  g.fillStyle = `rgb(${s(base)},${s(base)},${s(base)})`; g.fillRect(0, 0, 256, 256);
  g.fillStyle = `rgb(${s(line)},${s(line)},${s(line)})`;
  for (let i = 0; i < 256; i += 32) { g.fillRect(i, 0, 2, 256); g.fillRect(0, i, 256, 2); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
};

function skyEnv(E_sky, E_sunH, ev, groundAlbedo, sunDir = null) {
  // Sky env: uniform sky luminance L = E/π (giving the right illuminance E on a horizontal surface), brighter horizon,
  // bluer zenith; the ground reflects (sun + sky) × albedo / π. No sun disc in the env (the sun is a DirectionalLight).
  const L = U.preExpose(E_sky / Math.PI, ev);
  const Lg = U.preExpose(groundAlbedo * (E_sky + E_sunH) / Math.PI, ev);
  const s = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { top: { value: new THREE.Vector3(0.78, 0.9, 1.12).multiplyScalar(L) }, hor: { value: new THREE.Vector3(1.25, 1.3, 1.35).multiplyScalar(L) }, gnd: { value: new THREE.Vector3(1, 0.97, 0.92).multiplyScalar(Lg) } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 top, hor, gnd; varying vec3 vD; void main(){ float y = vD.y; vec3 c = y > 0.0 ? mix(hor, top, pow(y, 0.6)) : mix(hor * 0.6, gnd, smoothstep(0.0, 0.08, -y)); gl_FragColor = vec4(c, 1.0); }',
  });
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), mat));
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(s, 0.02);
  pm.dispose();
  return { env: rt.texture, background: rt.texture };
}

function buildRig(name) {
  const out = { lights: [], ev: 0, note: '' };
  if (name === 'studio') {
    // Softbox 1 × 0.7 m, 1,500 lux at the object, back-left 40°, 45° high, 5,500 K; bounce on the right 1.5 stops under;
    // linear grey 0.18 backdrop 1 m behind the object; env from the panels. EV for 1,500 lux.
    const LUX = 1500, SIZE = [1, 0.7], D = 1.3;
    out.ev = U.ev100FromLux(LUX);
    // "back-left 40°": from the left horizontal axis (−X) rotated 40° toward the back (−Z), as in the scenewright-lighting studio example
    const dir = new THREE.Vector3().fromArray(U.sunDirection(45, 230));
    const KEY = CENTER.clone().addScaledVector(dir, D);
    const cd = LUX * D * D;
    const key = new THREE.SpotLight(new THREE.Color(...U.kelvinToRGB(5500, { normalize: 'luminance' })), U.preExpose(cd, out.ev), 0, Math.PI / 5, 0.7, 2);
    key.position.copy(KEY); key.target.position.copy(CENTER);
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0001; key.shadow.normalBias = 0.0005; key.shadow.radius = 3;
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(...SIZE), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    panel.position.copy(KEY).addScaledVector(dir, 0.05); panel.lookAt(CENTER); panel.userData.noShadow = true;
    // bounce on the right, in front: 1.5 stops under the key at the object
    const FILL = new THREE.Vector3(0.9, 0.35, 0.6), cdFill = cd * Math.pow(2, -1.5) * FILL.distanceToSquared(CENTER) / (D * D);
    const fill = new THREE.PointLight(0xffffff, U.preExpose(cdFill, out.ev), 0, 2); fill.position.copy(FILL);
    // backdrop: grey 0.18 floor and wall, wall 1 m behind the object
    const grey = (w, h) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: gridTexture(0.18, 0.13), roughness: 0.9 }));
    const floor = grey(4, 4); floor.rotation.x = -Math.PI / 2; floor.material.map.repeat.set(16, 16);
    const wall = grey(4, 2.4); wall.position.set(0, 1.2, -1); wall.material.map.repeat.set(16, 9.6);
    out.lights.push(key, key.target, panel, fill, floor, wall);
    out.key = key; out.keySize = SIZE; out.floor = floor; out.wall = wall;
    scene.environment = R.envFromPanels(THREE, renderer, {
      center: CENTER.toArray(),
      panels: [
        { position: KEY.toArray(), size: SIZE, radiance: U.preExpose(U.luminanceFromCandela(cd, SIZE[0] * SIZE[1]), out.ev) },
        { position: FILL.toArray(), size: [0.8, 0.8], radiance: U.preExpose(U.luminanceFromCandela(cdFill, 0.64), out.ev) },
      ],
      room: { size: [4, 2.4, 4], radiance: U.preExpose(U.diffuseLuminance(LUX * 0.05, 0.18), out.ev) },
    });
    scene.background = new THREE.Color(0, 0, 0);
    out.patchDiffuse = 0.3;
    out.note = `studio · softbox 1×0.7 m · ${LUX} lux · 5500 K · bounce −1.5 stop`;
  } else {
    // Outdoor: sun 45°, azimuth 30°; backlight: sun 10° behind the object, 20° off axis. Clear sky, grey 0.2 ground.
    const back = name === 'back';
    const elev = back ? 10 : 45, az = back ? 180 + 20 : 30;
    const sun = U.sunLight(elev), sky = U.skyLux(elev);
    const dir = new THREE.Vector3().fromArray(U.sunDirection(elev, az));
    const E_sunH = sun.lux * Math.sin(elev * Math.PI / 180);
    // outdoor: EV from horizontal illuminance; backlight: EV for the object's shadow side (sky + ground bounce)
    out.ev = back ? U.ev100FromLux(sky * 0.5 + 0.2 * (sky + E_sunH) * 0.5) : U.ev100FromLux(E_sunH + sky);
    const light = new THREE.DirectionalLight(new THREE.Color(...U.kelvinToRGB(sun.kelvin, { normalize: 'luminance' })), U.preExpose(sun.lux, out.ev));
    light.position.copy(CENTER).addScaledVector(dir, 3); light.target.position.copy(CENTER);
    light.castShadow = true; light.shadow.mapSize.set(2048, 2048); light.shadow.bias = -0.0002; light.shadow.normalBias = 0.0008; light.shadow.radius = 1.5;
    const ground = new THREE.Mesh(new THREE.CircleGeometry(12, 64), new THREE.MeshStandardMaterial({ map: gridTexture(0.2, 0.14), roughness: 0.95 }));
    ground.rotation.x = -Math.PI / 2; ground.material.map.repeat.set(48, 48);
    out.lights.push(light, light.target, ground);
    out.dirLight = light;
    const e = skyEnv(sky, E_sunH, out.ev, 0.2);
    scene.environment = e.env; scene.background = e.background;
    out.note = `${back ? 'backlight · sun 10° behind' : 'outdoor · sun 45°'} · ${Math.round(sun.lux)} lux sun · ${Math.round(sky)} lux sky · ${Math.round(sun.kelvin)} K`;
  }
  for (const o of out.lights) scene.add(o);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Sample objects
// ---------------------------------------------------------------------------------------------------------------
const turntable = new THREE.Group(); scene.add(turntable);
const fixed = new THREE.Group(); scene.add(fixed);

function tileUV(geo, sizeU, sizeV, mat) {
  const t = mat.userData?.tile; // [metres, metres] per repeat (baked materials)
  if (!t) return geo;
  return scaleUV(geo, sizeU / t[0], sizeV / (t[1] ?? t[0]));
}

function defaultSample() {
  const g = new RoundedBoxGeometry(0.14, 0.14, 0.14, 4, 0.012);
  g.translate(0, 0.07, 0);
  return g;
}

function addSet(entry, x, { withPlane = true } = {}) {
  const m = entry.material;
  const sphere = new THREE.Mesh(tileUV(new THREE.SphereGeometry(0.075, 96, 48), Math.PI * 0.15, Math.PI * 0.075, m), m);
  sphere.position.set(x - 0.13, 0.075, 0.03);
  const sample = entry.sample ? entry.sample(THREE) : new THREE.Mesh(tileUV(defaultSample(), 0.14, 0.14, m), m);
  sample.position.x += x + 0.06;
  sample.traverse((o) => { if (o.isMesh && !entry.sample) o.material = m; });
  turntable.add(sphere, sample);
  let plane = null;
  if (withPlane) {
    // 0.3 × 0.3 m plane tilted 20°: shows tiling, and relief under raking light
    plane = new THREE.Mesh(tileUV(new THREE.BoxGeometry(0.3, 0.3, 0.012), 0.3, 0.3, m), m);
    plane.position.set(x + 0.02, 0.16, -0.22); plane.rotation.x = -0.35;
    turntable.add(plane);
  }
  return { sphere, sample, plane };
}

function addReferences() {
  // 18 % grey ball and chrome ball (lookdev standard): shows at once whether the light or the material is wrong
  const grey = new THREE.Mesh(new THREE.SphereGeometry(0.03, 48, 24), new THREE.MeshStandardMaterial({ color: new THREE.Color(PV.GREY_18, PV.GREY_18, PV.GREY_18), roughness: 0.7, metalness: 0 }));
  grey.position.set(-0.33, 0.03, 0.16); grey.userData.keepInClay = true;
  const chrome = new THREE.Mesh(new THREE.SphereGeometry(0.03, 48, 24), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.02, metalness: 1 }));
  chrome.position.set(-0.33, 0.03, 0.08); chrome.userData.keepInClay = true;
  fixed.add(grey, chrome);
  // reference grey ramp (GREY_RAMP) on the floor in front
  const ramp = PV.GREY_RAMP ?? [0.03, 0.05, 0.09, 0.18, 0.36, 0.6, 0.9];
  ramp.forEach((v, i) => {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.004, 0.035), new THREE.MeshStandardMaterial({ color: new THREE.Color(v, v, v), roughness: 0.9 }));
    p.position.set(-0.2 + i * 0.04, 0.002, 0.2); p.userData.keepInClay = true;
    fixed.add(p);
  });
  return { grey, chrome };
}

// ---------------------------------------------------------------------------------------------------------------
// Material library
// ---------------------------------------------------------------------------------------------------------------
const baker = new PBRBaker(THREE, renderer, { quality: ['low', 'med', 'high'].includes(q.get('q')) ? q.get('q') : 'med' });
const ctx = {
  THREE, renderer, baker, PBRBaker, EXAMPLES, scaleUV, PV,
  seed: Number(q.get('seed') ?? 1), wear: q.has('wear') ? Number(q.get('wear')) : null, query: q,
};

async function builtinLibrary() {
  // Built-in set: one baked material (chipped, rusty painted metal), a roughness ramp, and a few physical-values table entries.
  baker.define('painted-metal', { surf: EXAMPLES.paintedMetal, tile: [0.6, 0.6], bump: 3, seed: ctx.seed, wear: ctx.wear ?? 0.45, uniforms: { uPaint: [0.035, 0.12, 0.09] } });
  const painted = baker.material('painted-metal'); painted.userData.tile = [0.6, 0.6];
  baker.define('roughness-ramp', { surf: EXAMPLES.roughnessRamp, tile: [0.3, 0.3], bump: 0 });
  const ramp = baker.material('roughness-ramp'); ramp.userData.tile = [0.3, 0.3];
  const fromTable = (id) => {
    const e = PV.MATERIALS?.[id]; if (!e) return null;
    const m = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(...e.albedo), roughness: (e.roughness[0] + e.roughness[1]) / 2, metalness: e.metalness });
    if (e.clearcoat) { m.clearcoat = e.clearcoat.amount; m.clearcoatRoughness = e.clearcoat.roughness; }
    if (e.sheen) { m.sheen = 1; m.sheenColor = new THREE.Color(...e.sheen.color); m.sheenRoughness = e.sheen.roughness; }
    if (e.transmission) { m.transmission = e.transmission; m.ior = e.ior ?? 1.5; m.thickness = 0.01; }
    m.userData.group = e.group;
    return { name: id, material: m };
  };
  const extra = ['porcelain', 'copper', 'glass'].map((k) => fromTable(k) || Object.keys(PV.MATERIALS || {}).find((x) => x.includes(k)) && fromTable(Object.keys(PV.MATERIALS).find((x) => x.includes(k)))).filter(Boolean);
  return { materials: [{ name: 'painted-metal', material: painted }, { name: 'roughness-ramp', material: ramp }, ...extra] };
}

async function loadLibrary() {
  const lib = q.get('lib');
  if (!lib) return builtinLibrary();
  const mod = await import(new URL(lib, location.href).href);
  return (mod.default ?? mod.lookdev)(ctx);
}

// ---------------------------------------------------------------------------------------------------------------
// Camera: 4 fixed zoom levels around the sample
// ---------------------------------------------------------------------------------------------------------------
const VIEW_DIR = new THREE.Vector3(0.22, 0.32, 1).normalize();
let focus = { c: CENTER.clone(), r: 0.1 };
function zoomView(z) {
  const { c, r } = focus;
  if (z <= 0) return { pos: new THREE.Vector3(0, 0.33, 1.05), target: new THREE.Vector3(-0.02, 0.09, 0) };
  const dist = [0, 5.2 * r, 1.6 * r, 0.45 * r][Math.min(3, z)];
  const target = z >= 2 ? c.clone().add(new THREE.Vector3(0, r * 0.35, r * 0.75)) : c.clone(); // detail: look at the front face of the object
  return { pos: target.clone().addScaledVector(VIEW_DIR, dist), target };
}

// ---------------------------------------------------------------------------------------------------------------
// Build the room
// ---------------------------------------------------------------------------------------------------------------
const hud = document.getElementById('hud');
const ui = document.getElementById('ui');
if (q.get('hud') === '1') hud.style.display = 'block';
addEventListener('keydown', (e) => { if (e.key === 'h' || e.key === 'H') hud.style.display = hud.style.display === 'none' ? 'block' : 'none'; });

const rig = buildRig(RIG);
const refs = addReferences();
let lib = { materials: [] }, shown = [], bakeStats = null, measured = null;
let acc = null, controls = null, zoom = Math.max(0, Math.min(3, Number(q.get('zoom') ?? 1)));

function setTurn(angle) {
  // bake: object and shadows stay still, the camera orbits; otherwise: spin the turntable (PCF shadows recomputed)
  if (BAKE) {
    const v = zoomView(zoom), off = v.pos.clone().sub(v.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), -angle);
    camera.position.copy(v.target).add(off); controls ? (controls.target.copy(v.target), controls.update()) : camera.lookAt(v.target);
  } else { turntable.rotation.y = angle; renderer.shadowMap.needsUpdate = true; }
}

function setZoom(z) {
  zoom = z;
  const v = zoomView(z);
  camera.position.copy(v.pos);
  if (controls) { controls.target.copy(v.target); controls.update(); } else camera.lookAt(v.target);
  acc?.reset(); measured = null;
}

function materialWarnings() {
  const out = {};
  for (const e of lib.materials) {
    const m = e.material, w = [];
    if (!m) continue;
    const ud = m.userData?.pbr; // textured materials: the library may declare typical values to check
    const albedo = ud?.albedo ?? (m.map ? null : [m.color.r, m.color.g, m.color.b]);
    if (albedo && PV.checkPBR) w.push(...PV.checkPBR({ albedo, metalness: ud?.metalness ?? m.metalness, roughness: ud?.roughness ?? m.roughness, group: m.userData?.group, transmission: m.transmission ?? 0 }));
    if (m.transmission > 0 && !scene.environment) w.push('transparent materials need an env with lights to reflect');
    out[e.name] = w;
  }
  return out;
}

async function start() {
  ui.textContent = 'loading materials…';
  lib = await loadLibrary();
  const names = lib.materials.map((e) => e.name);
  const ab = (q.get('ab') ?? '').split(',').filter((n) => names.includes(n));
  const pick = (n) => lib.materials.find((e) => e.name === n);
  shown = ab.length === 2 ? [pick(ab[0]), pick(ab[1])] : [pick(q.get('mat')) ?? lib.materials[0]];
  if (!shown[0]) throw new Error('the library has no materials');
  if (shown.length === 2) { addSet(shown[0], -0.2, { withPlane: false }); addSet(shown[1], 0.2, { withPlane: false }); }
  else addSet(shown[0], 0);
  // the main sample decides the zoom framing
  const box = new THREE.Box3().setFromObject(turntable);
  const sph = box.getBoundingSphere(new THREE.Sphere());
  focus = shown.length === 2 ? { c: sph.center, r: sph.radius * 0.6 } : { c: new THREE.Box3().setFromObject(turntable.children[1]).getBoundingSphere(new THREE.Sphere()).center, r: Math.max(0.05, new THREE.Box3().setFromObject(turntable.children[1]).getBoundingSphere(new THREE.Sphere()).radius) };

  R.castAllShadows(scene);
  for (const o of rig.lights) if (o.isMesh && !o.material.isMeshBasicMaterial) o.castShadow = false; // floor and wall only receive shadows
  if (rig.dirLight) R.fitShadow(THREE, rig.dirLight, turntable, { margin: 0.1 });
  else R.fitShadow(THREE, rig.lights[0], turntable);
  if (q.get('clay') === '1') R.applyClay(THREE, scene);
  if (rig.patchDiffuse) R.patchEnvDiffuse(THREE, scene, rig.patchDiffuse);
  R.supportAO(THREE, [turntable], { planeY: 0, radius: 0.03 });
  if (DEBUG) turntable.traverse((o) => { if (o.isMesh) { const src = o.material; o.material = debugMaterial(src, DEBUG); o.userData.srcMaterial = src; } });

  if (baker.defs.size) {
    bakeStats = await baker.bake({ onProgress: (a, b) => { ui.textContent = `baking materials ${a}/${b}`; } });
  }
  if (DEBUG) turntable.traverse((o) => { if (o.isMesh && o.userData.srcMaterial) { o.material.dispose(); o.material = debugMaterial(o.userData.srcMaterial, DEBUG); } });
  renderer.shadowMap.needsUpdate = true;
  if (BAKE) {
    ui.textContent = 'baking softbox shadows…';
    // floor and wall need their own materials (bakePlanarShadows patches each surface's material)
    rig.floor.material = rig.floor.material.clone(); rig.wall.material = rig.wall.material.clone();
    await R.bakePlanarShadows(THREE, renderer, scene, camera, {
      light: rig.key, size: rig.keySize, samples: 96, perFrame: 8,
      planes: [
        { mesh: rig.floor, origin: [-2, 0, 2], u: [1, 0, 0], v: [0, 0, -1], size: [4, 4], res: [1024, 1024] },
        { mesh: rig.wall, origin: [-2, 0, -0.99], u: [1, 0, 0], v: [0, 1, 0], size: [4, 2.4], res: [1024, 614] },
      ],
    });
  }
  acc = new R.Accumulator(THREE, renderer, scene, camera, {
    lights: [], maxSamples: MANUAL ? 16 : 16, // anti-aliasing only, lights do not move (lighting shadows.md §1)
    ...(MANUAL ? { settleMs: 0, fadeMs: 0, showAfter: 0 } : {}),
  });
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.minDistance = 0.01; controls.maxDistance = 4; controls.maxPolarAngle = Math.PI * 0.495;
  controls.addEventListener('change', () => { acc.motion(); measured = null; });
  setZoom(zoom);
  buildUI(names);
  resolveReady();
}

function buildUI(names) {
  const link = (k, v) => { const p = new URLSearchParams(location.search); if (v === null) p.delete(k); else p.set(k, v); if (k === 'mat') p.delete('ab'); return '?' + p.toString(); };
  const row = (label, items) => `<div>${label}: ${items.map(([t, h, on]) => `<a href="${h}"${on ? ' class="on"' : ''}>${t}</a>`).join(' ')}</div>`;
  ui.innerHTML = [
    row('rig', [['studio', link('rig', 'studio'), RIG === 'studio'], ['outdoor', link('rig', 'outdoor'), RIG === 'outdoor'], ['backlight', link('rig', 'back'), RIG === 'back']]),
    row('zoom', [0, 1, 2, 3].map((z) => [String(z), link('zoom', z), zoom === z])),
    row('material', names.map((n) => [n, link('mat', n), shown.length === 1 && shown[0].name === n])),
    row('other', [['clay', link('clay', q.get('clay') === '1' ? null : '1'), q.get('clay') === '1'], ['spin', link('spin', SPIN ? '0' : '1'), SPIN]]),
  ].join('');
}

// ---------------------------------------------------------------------------------------------------------------
// Metering and the scenewright-director contract
// ---------------------------------------------------------------------------------------------------------------
function meter() {
  measured = R.meterCanvas(renderer.domElement, {
    greyBall: R.screenRect(THREE, refs.grey, camera),
    sample: R.screenRect(THREE, turntable, camera),
  }, { pairs: [['sample', 'greyBall', -3, 3]] });
}

window.__ready = false;
// capture tools may call __renderAt as soon as it exists: wait until the room is built (materials baked) before drawing
let resolveReady; const readyP = new Promise((r) => { resolveReady = r; });
window.__setView = (z) => setZoom(Number(z));
window.__setCamera = ({ pos, target }) => { camera.position.fromArray(pos); controls.target.fromArray(target); controls.update(); acc.reset(); };
window.__renderAt = async (t, warm = 3) => {
  await readyP;
  setTurn(2 * Math.PI * SPIN_HZ * t);
  acc.reset();
  if (DEBUG) { renderer.setRenderTarget(null); renderer.render(scene, camera); return; }
  for (let i = 0; i < acc.maxSamples + warm && !acc.render(); i++) { /* accumulate all samples: anti-aliasing */ }
  meter();
};
window.__check = () => ({
  errors, overlaps: [], fuzz: [],
  info: { rig: RIG, shadow: BAKE ? 'bake' : 'pcf', debug: DEBUG, rigNote: rig.note, ev100: +rig.ev.toFixed(2), zoom, shown: shown.map((e) => e.name), bake: bakeStats, loadMaxFrameMs: +loadMaxFrame.toFixed(1), loadMs: ready ? undefined : null, samples: acc?.n },
  materials: materialWarnings(),
  light: measured,
});

let frames = 0, fpsT = performance.now(), fps = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (!ready) { loadMaxFrame = Math.max(loadMaxFrame, now - lastFrameT); lastFrameT = now; }
  if (!acc) return;
  try {
    if (!MANUAL) {
      if (SPIN) { setTurn(2 * Math.PI * SPIN_HZ * (now - t0) / 1000); acc.motion(); }
      controls.update();
      const done = DEBUG ? (renderer.setRenderTarget(null), renderer.render(scene, camera), true) : acc.render();
      if ((done || SPIN) && !measured) meter();
    }
    if (!ready) { ready = true; window.__ready = true; window.__loadMs = Math.round(performance.now() - t0); if (MANUAL) window.__renderAt(0); }
  } catch (e) { if (errors.length < 20) errors.push(String(e?.message ?? e)); }
  try {
    frames++;
    if (now - fpsT > 1000) { fps = frames * 1000 / (now - fpsT); frames = 0; fpsT = now; }
    if (hud.style.display !== 'none') {
      const s = renderer.getDrawingBufferSize(new THREE.Vector2());
      const b = bakeStats ? `\nbake ${bakeStats.textureMB} MB · ${bakeStats.genMs} ms · longest frame ${bakeStats.maxFrameMs} ms` : '';
      hud.textContent = `fps ${fps.toFixed(0)}  ${s.x}×${s.y}  samples ${acc.n}/${acc.maxSamples}  draw ${renderer.info.render.calls}\n${rig.note}  EV ${rig.ev.toFixed(1)}\n${shown.map((e) => e.name).join(' | ')}  zoom ${zoom}${b}\nload ${window.__loadMs ?? '…'} ms · longest frame while loading ${loadMaxFrame.toFixed(0)} ms`;
    }
  } catch { /* a broken HUD must not break the room */ }
}
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  const s = renderer.getDrawingBufferSize(new THREE.Vector2()); acc?.setSize(s.x, s.y); measured = null;
});
requestAnimationFrame(frame);
start().catch((e) => { errors.push(String(e?.message ?? e)); ui.textContent = 'error: ' + (e?.message ?? e); });

// ---------------------------------------------------------------------------------------------------------------
// ?lib= module format  (placed next to index.html, or a path relative to it)
// ---------------------------------------------------------------------------------------------------------------
// export default async function (ctx) {
//   // ctx: { THREE, renderer, baker (shared PBRBaker — lookdev calls bake() itself), EXAMPLES, scaleUV, PV, seed, wear, query }
//   ctx.baker.define('brick', { surf: GLSL_SURF, tile: [0.9, 0.9], bump: 5, wear: ctx.wear ?? 0.4 });
//   const brick = ctx.baker.material('brick'); brick.userData.tile = [0.9, 0.9];   // lookdev scales sample UVs by tile
//   brick.userData.pbr = { albedo: [0.2, 0.06, 0.04], roughness: 0.85, metalness: 0 }; // typical values for checkPBR
//   return { materials: [
//     { name: 'brick', material: brick },
//     { name: 'oil-bottle', material: glass, sample: (THREE) => makeOilBottle(THREE) },  // own sample object, real size,
//   ] };                                                                                // origin at the base, material assigned
// }
