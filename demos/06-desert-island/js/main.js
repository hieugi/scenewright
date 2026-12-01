// Desert island — fixed-camera viewing scene, time × weather. Three.js r170, WebGL2, "light" profile.
// Page contract (scenewright-director conventions.md): ?hud=1 ?q= ?manual=1 + __renderAt ?check=1 ?clay=1 ?t= ?view= ?<part>=0,
// window.__ready / __check / __setVariant / __flashes.
import * as THREE from 'three';
import { CAM, ISLAND, WIND_DIR, FIRE, SHORE_TEX } from './config.js';
import { TIMES, WEATHERS, LABEL, VariantState, derive } from './variants.js';
import { kelvinToRGB, exposureFromEV100 } from './light-units.js';
import { makeNoiseTexture, makeWaterNormal } from './textures.js';
import { buildShoreData, buildTerrain, heightAt } from './island.js';
import { buildSky, skyGradCPU } from './sky.js';
import { buildSea, renderIslandMask } from './sea.js';
import { lightningAt, listFlashes } from './events.js';

const qs = new URLSearchParams(location.search);
const MANUAL = qs.get('manual') === '1';
const CHECK = qs.get('check') === '1';
const CLAY = qs.get('clay') === '1';
const off = (k) => qs.get(k) === '0';
const errors = [];
const errOnce = new Map();
function report(sys, e) {
  const msg = `${sys}: ${e && e.message ? e.message : e}`;
  const n = (errOnce.get(sys) || 0) + 1; errOnce.set(sys, n);
  if (n <= 3) { errors.push({ t: +clock.t.toFixed(2), msg }); console.error(msg); }
  return n;
}
window.addEventListener('error', (e) => { errors.push({ msg: 'window: ' + e.message }); showErr(e.message); });
window.addEventListener('unhandledrejection', (e) => { errors.push({ msg: 'promise: ' + (e.reason && e.reason.message || e.reason) }); showErr(String(e.reason)); });
function showErr(m) { const el = document.getElementById('err'); if (el && !window.__ready) { el.style.display = 'block'; el.textContent = 'Startup error: ' + m; } }

// ---------- loading: progress bar driven by the compositor (perf.md section 6)
const bar = document.getElementById('loadbar'), msgEl = document.getElementById('loadmsg');
let barFrom = 0;
async function say(msg, to) {
  msgEl.textContent = msg;
  const a = bar.animate([{ transform: `scaleX(${barFrom})` }, { transform: `scaleX(${to})` }], { duration: 600, fill: 'forwards', easing: 'ease-out' });
  barFrom = to; await a.ready; await new Promise((r) => setTimeout(r, 16));
}

// ---------- quality level: chosen at load, then locked
let q = qs.get('q') || 'auto';
const qAuto = q === 'auto';
if (qAuto) q = 'med';
const QUAL = {
  low: { pr: 0.75, shadow: 1024, rain: 3000, aa: false },
  med: { pr: 1.0, shadow: 2048, rain: 6000, aa: true },
  high: { pr: 1.5, shadow: 2048, rain: 10000, aa: true },
  ultra: { pr: 2.0, shadow: 2048, rain: 10000, aa: true },
};
const QQ = QUAL[q] || QUAL.med;

// ---------- renderer, camera
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: QQ.aa, powerPreference: 'high-performance', preserveDrawingBuffer: MANUAL || CHECK });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QQ.pr) * (+qs.get('scale') || 1));
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1;
renderer.shadowMap.enabled = !off('shadows');
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x888888, 0.0002); // Three's built-in materials (sand, trees, rocks) get fog with the same colour and density as the custom shaders
const camera = new THREE.PerspectiveCamera(CAM.fov, innerWidth / innerHeight, CAM.near, CAM.far);
const VIEWS = {
  main: { pos: CAM.pos, target: CAM.target, fov: CAM.fov },
  // the person impostor is only correct from the main camera position: close-up = same position, narrower FOV
  person: { pos: CAM.pos, target: [-1.75, 0.55, -33.4], fov: 3.2 },
  fire: { pos: CAM.pos, target: [-2.3, 0.6, -34.3], fov: 6 },
  island: { pos: CAM.pos, target: [-3, 2.5, -45], fov: 14 },
  shore: { pos: CAM.pos, target: [0.5, 0.05, -32.5], fov: 9 },
  palms: { pos: CAM.pos, target: [-3.2, 7.2, -47], fov: 9 },
  crown: { pos: CAM.pos, target: [-7.6, 11.0, -45.7], fov: 4 },
  sharkuturn: { pos: CAM.pos, target: [12.5, -0.2, -24.0], fov: 14 },
  sharkturn: { pos: CAM.pos, target: [2.6, -0.2, -21.8], fov: 13 },
  shark: { pos: CAM.pos, target: [8.0, 0.0, -20.0], fov: 7 },
  fireclose: { pos: CAM.pos, target: [-2.6, 0.45, -34.9], fov: 2.2 },
};
function setView(name) {
  const v = VIEWS[name] || VIEWS.main;
  camera.position.set(...v.pos); camera.lookAt(...v.target); camera.fov = v.fov; camera.updateProjectionMatrix();
}
setView(qs.get('view') || 'main');
const viewYaw = Math.atan2(CAM.target[0] - CAM.pos[0], -(CAM.target[2] - CAM.pos[2]));
function dirAzEl(az, el, out) {
  const a = viewYaw + az * Math.PI / 180, e = el * Math.PI / 180;
  return out.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
}

// ---------- shared uniforms
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const C3 = () => new THREE.Color(0, 0, 0);
const U = {
  uTime: { value: 0 }, uNoise: { value: null }, uClay: { value: CLAY ? 1 : 0 },
  uSunDir: { value: V3(0, 1, 0) }, uMoonDir: { value: V3(0, -1, 0) },
  uZen: { value: C3() }, uMid: { value: C3() }, uHor: { value: C3() }, uZenA: { value: C3() }, uMidA: { value: C3() }, uHorA: { value: C3() },
  uBelt: { value: 0 }, uSunDisc: { value: C3() }, uSunHalo: { value: C3() }, uMoonDisc: { value: C3() }, uMoonHalo: { value: C3() },
  uStars: { value: 0 }, uCover: { value: 0 }, uCloudDark: { value: 0 }, uCloudLit: { value: C3() }, uCloudAmb: { value: C3() },
  uCloudOff: { value: new THREE.Vector2() }, uFlash: { value: 0 }, uFlashDir: { value: V3(0, 0.3, -1).normalize() }, uFlashCol: { value: new THREE.Color(0.8, 0.85, 1.0) },
  uShore: { value: null }, uShoreC: { value: new THREE.Vector2(ISLAND.cx, ISLAND.cz) }, uShoreS: { value: SHORE_TEX.size },
  uSurf: { value: 0.4 }, uSurfT: { value: 8 }, uSurfPh: { value: 0 }, uWindT: { value: 0 },
  uSandCol: { value: new THREE.Color(0.66, 0.58, 0.40) },
  uWet: { value: 0 }, uRain: { value: 0 }, uAsh: { value: 0 }, uEmber: { value: 0 }, uWrack: { value: 5.2 },
  uFirePos: { value: V3(FIRE.x, 0, FIRE.z) }, uEmberCol: { value: C3() }, uFireCol: { value: C3() },
  uSunIrr: { value: C3() }, uMoonIrr: { value: C3() }, uMoonGlint: { value: C3() }, uSkyIrr: { value: C3() }, uGroundIrr: { value: C3() },
  uFogCol: { value: C3() }, uFogDen: { value: 0.0002 }, uHorizonHaze: { value: 0 },
  uWindDir: { value: new THREE.Vector2(WIND_DIR[0], WIND_DIR[1]) }, uWind: { value: 0.2 }, uGust: { value: 0 },
};
const G = { THREE, scene, camera, renderer, uniforms: U, q, QQ, aoSpots: [], heightAt, manual: MANUAL, clay: CLAY, off, report, dirAzEl, viewYaw };
window.__G = G;

// ---------- variant state (URL)
const tk0 = TIMES.includes(qs.get('time')) ? qs.get('time') : 'sunset';
const wk0 = WEATHERS.includes(qs.get('weather')) ? qs.get('weather') : 'sunny';
const VS = new VariantState(tk0, wk0);
G.VS = VS;

// ---------- clock: live or ?manual=1
const clock = { t: +(qs.get('t') || 20), last: performance.now(), dt: 1 / 60 };

// ---------- lights
const key = new THREE.DirectionalLight(0xffffff, 1);
key.castShadow = true;
key.shadow.mapSize.set(QQ.shadow, QQ.shadow);
key.shadow.bias = -0.0004; key.shadow.normalBias = 0.03; key.shadow.radius = 2;
const sc = key.shadow.camera; sc.left = -17; sc.right = 17; sc.top = 17; sc.bottom = -17; sc.near = 1; sc.far = 160;
key.target.position.set(ISLAND.cx, 1.5, ISLAND.cz - 1);
scene.add(key, key.target);
const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
scene.add(hemi);
const fireLight = new THREE.PointLight(0xff9040, 0, 7, 2); // decay 2 (1/d²) + soft cutoff at 7 m
fireLight.position.set(FIRE.x, 0.5, FIRE.z);
scene.add(fireLight);
G.lights = { key, hemi, fireLight };

// ---------- build the scene
const systems = [];
async function build() {
  await say('Sinh texture…', 0.12);
  U.uNoise.value = makeNoiseTexture();
  G.waterNormal = makeWaterNormal();
  await say('Shaping the island, computing shore distance…', 0.3);
  const shore = buildShoreData();
  U.uShore.value = shore.tex; G.shore = shore;
  FIRE.y = heightAt(FIRE.x, FIRE.z); U.uFirePos.value.y = FIRE.y;
  fireLight.position.y = FIRE.y + 0.55;
  // modules build their own parts; if one fails, the scene still runs (perf.md section 1)
  const names = ['palms', 'vegetation', 'fire', 'rain', 'creatures', 'person', 'debris', 'windblown'];
  const mods = await Promise.allSettled(names.map((n) => import(`./${n}.js`)));
  await say('Planting palms and bushes…', 0.5);
  for (let i = 0; i < names.length; i++) {
    if (mods[i].status !== 'fulfilled') { report('load ' + names[i], mods[i].reason); continue; }
    if (off(names[i])) continue;
    try { const s = await mods[i].value.build(G); if (s) { s.name = names[i]; systems.push(s); } } catch (e) { report('build ' + names[i], e); }
  }
  await say('Laying sand, filling the sea…', 0.72);
  const terrain = buildTerrain(G); scene.add(terrain); G.terrain = terrain;
  const sky = buildSky(G); scene.add(sky);
  const sea = off('sea') ? null : buildSea(G); if (sea) scene.add(sea);
  // fake reflection mask of the island (captured once)
  const maskObjs = [terrain, ...systems.flatMap((s) => s.reflect || [])];
  renderIslandMask(G, renderer, maskObjs);
  await say('Turning on the lights…', 0.9);
  applyFrame(clock.t, 0);
  renderer.compile(scene, camera);
}

// ---------- apply parameters every frame
const tmpV = V3(), sunD = V3(), moonD = V3();
const col = (c, rgb, k = 1) => c.setRGB(rgb[0] * k, rgb[1] * k, rgb[2] * k);
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const mixc = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const ssj = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
let cloudOff = [0, 0], lastT = null;
G.P = null; G.D = null;

function applyFrame(t, dt) {
  const P = VS.update(t);
  const D = derive(P);
  G.P = P; G.D = D;
  U.uTime.value = t;
  dirAzEl(P.sunAz, P.sunElev, sunD); dirAzEl(P.moonAz, P.moonElev, moonD);
  U.uSunDir.value.copy(sunD); U.uMoonDir.value.copy(moonD);
  const expo = D.expo;
  // sun, moon, sky (pre-exposed)
  const sunE = D.sunLux * expo;
  col(U.uSunIrr.value, D.sunK, sunE);
  const moonK = [0.62, 0.74, 1.0];
  const moonE = D.moonLux * expo * 3.0;                  // "day for night": pale blue moonlight, a little stronger than real
  col(U.uMoonIrr.value, moonK, moonE);
  col(U.uMoonGlint.value, moonK, moonE * P.moonVis ** 1.5); // when clouds cover the moon, the moon path on the sea fades first
  const skyE = D.skyL * expo;
  // sky colour bands: shape tuned by hand, magnitude = skyE/π
  const shape = (k) => P[k];
  const avg = lum(shape('hor')) * 0.3 + lum(shape('mid')) * 0.35 + lum(shape('zen')) * 0.35;
  const avgA = lum(shape('horA')) * 0.3 + lum(shape('midA')) * 0.35 + lum(shape('zenA')) * 0.35;
  const scale = (skyE / Math.PI) / Math.max(0.5 * (avg + avgA), 1e-6) * 1.15;
  // overcast sky: colour bands flatten toward one shared grey (mean brightness of the whole sky), no orange horizon streak kept
  const skyAvgL = (lum(P.zen) + lum(P.mid) + lum(P.hor) + lum(P.zenA) + lum(P.midA) + lum(P.horA)) / 6;
  // ... but keeps the hue of the hour (warm at sunset, cold at dusk/night) so the hour still reads in bad weather
  const tn = (P.tint || [1, 1, 1]).map((v) => 1 + (v - 1) * 0.55);
  const grey = (c) => { const l = lum(c) * (1 - P.cool * 0.6) + skyAvgL * P.cool * 0.6; return mixc(c, [l * 0.93 * tn[0], l * 0.98 * tn[1], l * 1.07 * tn[2]], P.cool * 0.82); };
  for (const k of ['zen', 'mid', 'hor', 'zenA', 'midA', 'horA']) col(U['u' + k[0].toUpperCase() + k.slice(1)].value, grey(P[k]), scale);
  U.uBelt.value = P.belt;
  // sun: disc and halo; moon; stars
  const sunVisible = P.sunVis * ssj(-1.2, 0.4, P.sunElev);
  const sunClear = D.sunLux / Math.max(P.sunDirect, 1e-3);
  col(U.uSunDisc.value, D.sunK, Math.min(sunClear * expo * 30, 6) * sunVisible + 0.0);
  const lowSun = ssj(25, 2, P.sunElev);
  col(U.uSunHalo.value, D.sunK, (skyE / Math.PI) * (1.2 + 4.5 * lowSun) * P.sunVis * ssj(-6, 0, P.sunElev));
  const moonVis = P.moonVis * D.moonUp;
  col(U.uMoonDisc.value, [0.92, 0.94, 1.0], 2.4 * moonVis);
  col(U.uMoonHalo.value, [0.6, 0.7, 1.0], 0.16 * moonVis);
  U.uStars.value = P.stars * 0.9;
  // clouds
  U.uCover.value = P.cover; U.uCloudDark.value = P.dark;
  const sunLitE = sunClear * expo;
  const litK = ssj(-7, -1, P.sunElev);
  col(U.uCloudLit.value, D.sunK, (sunLitE / Math.PI) * 0.75 * litK * (1 - 0.8 * P.dark) + 0);
  const skyAvgCol = grey(mixc(P.mid, P.zen, 0.5)).map((v) => v * scale);
  const ca = mixc(skyAvgCol, [lum(skyAvgCol), lum(skyAvgCol), lum(skyAvgCol) * 1.05], 0.7);
  col(U.uCloudAmb.value, ca, 1.25 * (1.15 - 0.55 * P.dark) + 0);
  if (moonVis > 0) { U.uCloudLit.value.r += moonE * 0.05; U.uCloudLit.value.g += moonE * 0.06; U.uCloudLit.value.b += moonE * 0.08; }
  // clouds drift with the wind: drift = ∫speed dτ = 0,006·t + 0,03·∫W (integrated phase, deterministic over the transition schedule)
  const cd_ = 0.006 * t + 0.03 * P.windT;
  cloudOff = [-WIND_DIR[0] * cd_, -WIND_DIR[1] * cd_]; lastT = t;
  U.uCloudOff.value.set(cloudOff[0], cloudOff[1]);
  // lightning: events are functions of t (events.js)
  const L = lightningAt(t, P.bolt, viewYaw);
  // flashes have a fixed physical luminance → after exposure: bright at night, mild at noon (normalized by expo^0,5, units-exposure.md section 7)
  const flashK = Math.min(1.4, Math.max(0.18, 0.35 * Math.sqrt(expo / exposureFromEV100(8))));
  L.flash *= flashK;
  U.uFlash.value = L.flash; if (L.dir) U.uFlashDir.value.set(...L.dir);
  G.lightning = L;
  // fog: horizon colour along the view direction, pulled toward grey by haze
  const hz = skyGradCPU([Math.sin(viewYaw), 0, -Math.cos(viewYaw)], U);
  const hl = lum(hz);
  const fogc = mixc(hz, [hl, hl * 1.02, hl * 1.07], Math.min(1, P.haze * 0.8 + P.cool * 0.5));
  col(U.uFogCol.value, fogc, 1);
  U.uFogDen.value = 0.00006 + 0.0045 * P.haze * P.haze + 0.009 * P.rain * P.rain;
  U.uHorizonHaze.value = Math.min(1, 0.25 + P.haze * 0.9);
  scene.fog.color.copy(U.uFogCol.value); scene.fog.density = U.uFogDen.value;
  // sea, shore waves, wind, rain
  if (U.uSea) { U.uSea.value = P.sea; U.uSteep.value = 0.35 + 0.45 * P.wind; U.uGrey.value = P.cool; }
  U.uSurf.value = P.surf; U.uSurfT.value = 7.5 + 2.5 * P.wind; U.uSurfPh.value = P.surfPh; U.uWindT.value = P.windT;
  U.uWind.value = P.wind; U.uRain.value = P.rain; U.uWet.value = P.wet;
  U.uGust.value = 0.5 + 0.5 * Math.sin(t * 0.37) * Math.sin(t * 0.113 + 1.3);
  U.uAsh.value = Math.min(1, P.ash + P.ember * 0.5 + P.flame);
  // key light: sun while above the horizon, moon at night (crossing 0 at the handover)
  const useSun = P.sunElev > -3.5;
  key.position.copy(useSun ? sunD : moonD).multiplyScalar(70).add(key.target.position);
  if (useSun) { key.color.setRGB(...D.sunK); key.intensity = sunE; }
  else { key.color.setRGB(...moonK); key.intensity = moonE; }
  key.castShadow = renderer.shadowMap.enabled && key.intensity > 1e-4;
  // hemisphere sky light + bounce from the sand
  // less saturated night sky light: deep blue + orange firelight added up to a pinkish purple on the sand (critic round 1)
  const skyCol0 = grey(mixc(P.zen, P.mid, 0.6)), skyCol = mixc(skyCol0, [lum(skyCol0), lum(skyCol0), lum(skyCol0)], 0.55 * P.night); const sl = lum(skyCol) || 1;
  hemi.color.setRGB(skyCol[0] / sl, skyCol[1] / sl, skyCol[2] / sl); hemi.intensity = skyE * (P.fill || 1) + (useSun ? 0 : moonE * 0.15);
  const sand = U.uSandCol.value;
  const bounce = (sunE * Math.max(sunD.y, 0) + skyE) * 0.45;
  hemi.groundColor.setRGB(sand.r * bounce / Math.max(hemi.intensity, 1e-6), sand.g * bounce / Math.max(hemi.intensity, 1e-6), sand.b * bounce / Math.max(hemi.intensity, 1e-6));
  hemi.intensity += L.flash * 0.9;
  key.intensity += 0; // flashes light the scene through the hemisphere light (palms, person, sand all brighten)
  col(U.uSkyIrr.value, skyCol, skyE / sl); U.uSkyIrr.value.addScalar(L.flash * 0.5);
  col(U.uGroundIrr.value, [sand.r, sand.g, sand.b], bounce);
  if (U.uIslSand) {
    const eI = (sunE * Math.max(sunD.y, 0) * 0.7 + skyE * 0.8 + moonE * 0.3) / Math.PI;
    U.uIslSand.value.setRGB(sand.r * eI, sand.g * eI, sand.b * eI);
    U.uIslVeg.value.setRGB(0.035 * eI, 0.06 * eI, 0.02 * eI);
  }
  G.expo = expo; G.sunE = sunE; G.skyE = skyE; G.moonE = moonE;
  // subsystems
  for (const s of systems) {
    if (s.dead) continue;
    try { s.update && s.update(t, dt, P, D); } catch (e) { if (report(s.name, e) > 20) s.dead = true; }
  }
}

// ---------- robust frame loop: rAF on the first line, each subsystem has its own try/catch
const perf = { frames: [], hitches: 0, lastHud: 0 };
let running = !MANUAL;
function frame(now) {
  if (running) requestAnimationFrame(frame);
  const raw = Math.max(0, (now - clock.last) / 1000), dt = Math.min(0.1, raw); clock.last = now;
  clock.t += dt; clock.dt = dt;
  try { applyFrame(clock.t, dt); } catch (e) { report('apply', e); }
  try { renderer.render(scene, camera); } catch (e) { report('render', e); }
  perf.frames.push(raw * 1000); if (raw > 0.1 && clock.t > 3) perf.hitches++;
  if (perf.frames.length > 240) perf.frames.shift();
  try { hud(now); } catch (e) { report('hud', e); }
  try { vstatus(now); } catch (e) { report('vstat', e); }
}
// status line under the panel: shows that the press was received, how far the transition is, and which combinations look the same by rule
let vstatEl = null, vstatLast = 0, vstatText = '';
function vstatus(now) {
  if (now - vstatLast < 150) return; vstatLast = now;
  vstatEl = vstatEl || document.getElementById('vstat'); if (!vstatEl) return;
  const k = VS.k === undefined ? 1 : VS.k;
  let txt = (k < 0.999 ? 'Switching → ' : '') + LABEL[VS.tk] + ' · ' + LABEL[VS.wk] + (k < 0.999 ? ' ' + Math.round(k * 100) + ' %' : '');
  if (VS.tk === 'night' && (VS.wk === 'sunny' || VS.wk === 'clear')) txt += ' (at night: Sunny = Clear)';
  if (txt !== vstatText) { vstatEl.textContent = txt; vstatText = txt; }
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
  const P = G.P, info = renderer.info;
  hudEl.textContent = `fps ${(1000 / avg).toFixed(1)}  p95 ${p95.toFixed(1)} ms  max ${mx.toFixed(0)} ms  hitches>100ms ${perf.hitches}\n`
    + `render ${renderer.domElement.width}×${renderer.domElement.height} / display ${innerWidth}×${innerHeight}  q=${q}${qAuto ? ' (auto, ' + (qLocked ? 'locked' : 'measuring') + ')' : ' (locked)'}\n`
    + `draw ${info.render.calls}  tris ${(info.render.triangles / 1000).toFixed(0)}k  GPU ${gpuName}\n`
    + `${LABEL[VS.tk]} · ${LABEL[VS.wk]}  sun ${P.sunElev.toFixed(1)}°  EV ${P.ev.toFixed(1)}  wind ${P.wind.toFixed(2)}  rain ${P.rain.toFixed(2)}  fire ${P.flame.toFixed(2)}`;
}
// Automatic quality (only with ?q=auto, the default): during the first ~16 s, every 2 s, step the render scale down
// while the average frame is over 34 ms (under ~29 fps) — 1.0 → 0.85 → 0.72 → 0.6 of the device pixel ratio — or up to
// 1.5 on a fast high-DPI screen; then lock (changing resolution later would make the picture "breathe").
let qLocked = !qAuto;
const PR_STEPS = [1.5, 1.25, 1.0, 0.85, 0.72, 0.6];
let prStep = 2, autoTicks = 0;
function autoQuality() {
  if (qLocked || MANUAL) return;
  if (clock.t < 3) return;                   // skip shader compiles and the first frames
  const f = perf.frames.slice(-60); if (f.length < 60) return;
  const avg = f.reduce((a, b) => a + b, 0) / f.length;
  autoTicks++;
  let next = prStep;
  if (avg > 34 && prStep < PR_STEPS.length - 1) next = prStep + 1;
  else if (avg < 14 && prStep > 0 && (devicePixelRatio || 1) > 1.2 && autoTicks < 3) next = prStep - 1;
  if (next !== prStep) {
    prStep = next;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, PR_STEPS[prStep]));
    renderer.setSize(innerWidth, innerHeight, false);
    q = 'auto ' + PR_STEPS[prStep].toFixed(2);
    perf.frames.length = 0;
  }
  if (autoTicks >= 8 || (next === prStep && autoTicks >= 3 && avg <= 34 && avg >= 14)) qLocked = true;
}

// ---------- UI: two rows of buttons, state in the URL, keyboard shortcuts
function setVariant(tk, wk, instant = false) {
  VS.set(tk, wk, clock.t, instant);
  for (const b of document.querySelectorAll('#panel button[data-k]')) b.classList.toggle('on', b.dataset.v === (b.dataset.k === 'time' ? VS.tk : VS.wk));
  try { const u = new URL(location.href); u.searchParams.set('time', VS.tk); u.searchParams.set('weather', VS.wk); history.replaceState(null, '', u); } catch (e) { /* iframe sandbox */ }
}
function buildUI() {
  const add = (row, k, list) => { for (const v of list) { const b = document.createElement('button'); b.textContent = LABEL[v]; b.dataset.k = k; b.dataset.v = v; row.appendChild(b); } };
  add(document.getElementById('rowTime'), 'time', TIMES);
  add(document.getElementById('rowWeather'), 'weather', WEATHERS);
  const panel = document.getElementById('panel');
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.k === 'time') { startAudio(); setVariant(b.dataset.v, VS.wk); }
    else if (b.dataset.k === 'weather') { startAudio(); setVariant(VS.tk, b.dataset.v); }
    else if (b.id === 'btnMute') toggleMute();
    else if (b.id === 'btnHide') { panel.classList.toggle('min'); b.textContent = panel.classList.contains('min') ? 'Show panel' : 'Hide panel'; }
    else if (b.id === 'btnHud') hudOn = !hudOn;
  });
  window.addEventListener('pointerdown', () => startAudio());
  window.addEventListener('keydown', (e) => {
    if (e.key === 'h' || e.key === 'H') hudOn = !hudOn;
    else if (e.key === 'm' || e.key === 'M') toggleMute();
    else if (e.key === 'p' || e.key === 'P') document.getElementById('btnHide').click();
    else if (e.key >= '1' && e.key <= '5') { startAudio(); setVariant(TIMES[+e.key - 1], VS.wk); }
  });
  setVariant(VS.tk, VS.wk, true);
  if (!MANUAL && qs.get('ui') !== '0') panel.classList.add('show'); else panel.style.display = 'none';
}

// ---------- sound: only starts after the first click; has a mute button
let audio = null, audioWanted = !off('audio'), muted = false;
async function startAudio() {
  if (audio || !audioWanted || MANUAL) return;
  audio = 'starting';
  try { const m = await import('./audio.js'); audio = await m.startAudio(G); audio.setMuted(muted); updateMuteBtn(); }
  catch (e) { report('audio', e); audio = null; audioWanted = false; }
}
function toggleMute() {
  if (!audio) { muted = false; startAudio(); return; }
  muted = !muted; if (audio.setMuted) audio.setMuted(muted); updateMuteBtn();
}
function updateMuteBtn() { document.getElementById('btnMute').textContent = audio && !muted ? 'Sound: on' : 'Sound: off'; }
G.getAudio = () => audio;

// ---------- verification API
window.__setVariant = (tk, wk) => setVariant(tk, wk, true);
window.__switchTo = (tk, wk, t) => { if (t !== undefined) clock.t = t; setVariant(tk, wk, false); }; // smooth switch (to capture transition sequences)
window.__flashes = (a, b) => listFlashes(a, b, VS.cur.bolt || 1, viewYaw);
window.__setView = (name) => setView(name);
window.__setCamera = ({ pos, target, fov }) => { if (pos) camera.position.set(...pos); if (target) camera.lookAt(...target); if (fov) { camera.fov = fov; camera.updateProjectionMatrix(); } };
window.__renderAt = async (t, warm = 3) => {
  running = false;
  for (let i = warm; i >= 0; i--) {
    const tt = t - i / 60; clock.t = tt;
    applyFrame(tt, i === warm ? 0 : 1 / 60);
    renderer.render(scene, camera);
  }
  return true;
};
// overlaps between objects placed on the sand (circular collision shapes on XZ; scene-assembly.md): skip parts of the same object
function overlaps() {
  const cs = G.colliders || [], out = [];
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
    const a = cs[i], b = cs[j]; if (a.name === b.name || (a.group && a.group === b.group)) continue; // the person sitting on the log is intentional
    const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < a.r + b.r - 0.02) out.push(`${a.name} × ${b.name}: ${(a.r + b.r - d).toFixed(2)} m`);
  }
  return out;
}
function regionStats() {
  const c = renderer.domElement, w = 160, h = Math.round(160 * c.height / c.width);
  const x = document.createElement('canvas'); x.width = w; x.height = h;
  const g = x.getContext('2d'); g.drawImage(c, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const reg = { all: [0, 1, 0, 1], sky: [0, 1, 0, 0.36], sea: [0, 1, 0.62, 1], island: [0.1, 0.55, 0.38, 0.56], person: [0.18, 0.3, 0.47, 0.56] };
  const out = {};
  for (const k in reg) {
    const [x0, x1, y0, y1] = reg[k]; let s = 0, n = 0; const v = [];
    for (let yy = Math.floor(y0 * h); yy < Math.floor(y1 * h); yy++) for (let xx = Math.floor(x0 * w); xx < Math.floor(x1 * w); xx++) {
      const i = (yy * w + xx) * 4, l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; s += l; n++; v.push(l);
    }
    v.sort((a, b) => a - b);
    out[k] = { mean: +(s / n).toFixed(3), p05: +v[Math.floor(n * 0.05)].toFixed(3), p95: +v[Math.floor(n * 0.95)].toFixed(3) };
  }
  return out;
}
window.__check = () => {
  const P = G.P || {};
  const r = {
    errors: errors.slice(), overlaps: overlaps(), fuzz: [],
    info: { time: VS.tk, weather: VS.wk, t: +clock.t.toFixed(2), q, ev: +(P.ev || 0).toFixed(2), sunElev: +(P.sunElev || 0).toFixed(1),
      draw: renderer.info.render.calls, tris: renderer.info.render.triangles, systems: systems.map((s) => s.name + (s.dead ? '(off)' : '')),
      url: location.search },
  };
  if (CHECK) {
    try { renderer.render(scene, camera); const reg = regionStats(); const w = [];
      const tgt = { night: [0.08, 0.22], dusk: [0.15, 0.35], dawn: [0.3, 0.55], sunset: [0.3, 0.55], noon: [0.45, 0.7] }[VS.tk];
      if (tgt && (reg.all.mean < tgt[0] || reg.all.mean > tgt[1])) w.push(`mean brightness ${reg.all.mean} outside range ${tgt}`);
      r.light = { regions: reg, ratios: {}, contacts: [], warnings: w };
    } catch (e) { r.light = { error: String(e) }; }
  }
  return r;
};

// ---------- startup
window.addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight, false); });
document.addEventListener('visibilitychange', () => { const a = G.getAudio(); if (a && a.ctx) { if (document.hidden) a.ctx.suspend(); else if (!muted) a.ctx.resume(); } });
(async () => {
  try {
    await build();
    buildUI();
    if (MANUAL) { await window.__renderAt(clock.t, 1); }
    else { clock.last = performance.now(); requestAnimationFrame(frame); setInterval(autoQuality, 2000); }
    if (MANUAL) document.getElementById('load').remove();
    else { document.getElementById('load').style.opacity = 0; setTimeout(() => document.getElementById('load').remove(), 700); }
    window.__ready = true;
  } catch (e) { window.__err = String(e && e.stack || e); showErr(window.__err); report('init', e); }
})();
