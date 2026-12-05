// Lights and effects.
//   Lights (scenewright-lighting rigs.md §5, shadows.md §8): golden-hour sun with one 2048 shadow map that follows the hero
//   (snapped to shadow texels so edges do not crawl), sky/ground hemisphere fill, and a pool of 8 point lights given to
//   the strongest sources near the camera (lanterns, shrines, spells, fire vents) with fades; the mist pass reads it.
//   Particles: two instanced quad systems (additive glow/sparks, alpha dust/smoke) that never touch the character mask,
//   swing trails as one dynamic ribbon mesh.
// API: initFX(scene), updateFX(dt, focusX, focusZ), fxSparks(x,y,z,n,color,o), fxDust(x,y,z,n,o), fxGlow(...),
//      fxRing(x,y,z,r0,r1,dur,color), fxTrail(key) → {push(ax,ay,az,bx,by,bz), end()}, fxLight(x,y,z,color,I,range,dur),
//      addLightSource(src) for persistent sources {x,y,z,color,intensity,range,flicker,on?}, LT.
// Pixel polish (round 1): every sprite keeps at least ~1.5 texels and loses alpha instead of shrinking below that (no
// sub-texel glitter); glow, dust and trail alpha are stepped into a few bands (crisp pixel-art falloff, few colours);
// rings keep a width of at least 1.5 texels. Reactions on the bus: coin pop and magnet trail, potion / power / skill
// bursts, the checkpoint shrine lighting up on the activation curve (scenewright-gameplay feedback.md §2).
import * as THREE from 'three';
import { G, bus, clamp, lerp, damp, dist2, swapRemove, smooth } from './state.js';
import { R, CAM } from './render.js';
import { HEX, SH } from './look.js';

export const LT = { hemi: null, sun: null, fill: null, pool: [], sources: [], flashes: [], tick: 0, timer: 0, sunDir: new THREE.Vector3(-0.88, 0.44, -0.24).normalize() };
const POOL = 8;

function n1(t, s) { const i = Math.floor(t), f = t - i, h = (k) => { const x = Math.sin((k + s * 57.3) * 12.9898) * 43758.5453; return x - Math.floor(x); }; const u = f * f * (3 - 2 * f); return lerp(h(i), h(i + 1), u) * 2 - 1; }

export function initFX(scene) {
  LT.hemi = new THREE.HemisphereLight(HEX.skyTop, 0x9a8a60, 1.55); scene.add(LT.hemi);
  const sun = LT.sun = new THREE.DirectionalLight(HEX.sun, 3.4); sun.castShadow = true;
  const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  sun.shadow.mapSize.set(coarse ? 1536 : 2048, coarse ? 1536 : 2048);
  const sc = sun.shadow.camera; sc.left = -28; sc.right = 28; sc.top = 28; sc.bottom = -28; sc.near = 1; sc.far = 160;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.045;
  scene.add(sun); scene.add(sun.target);
  LT.fill = new THREE.DirectionalLight(HEX.fill, 0.45); LT.fill.position.set(40, 30, 40); scene.add(LT.fill);
  for (let i = 0; i < POOL; i++) { const l = new THREE.PointLight(0xffb060, 0, 10, 2); l.position.set(0, -50, 0); scene.add(l); LT.pool.push({ l, src: null, k: 0 }); }
  initParticles(scene); initTrails(scene); initReactions();
}

export function addLightSource(src) { if (src.on === undefined) src.on = 1; src.seed = src.seed || Math.random() * 100; LT.sources.push(src); return src; }
export function removeLightSource(src) { const i = LT.sources.indexOf(src); if (i >= 0) LT.sources.splice(i, 1); }
/** Short flash light (impacts, spells). */
export function fxLight(x, y, z, color, intensity, range = 8, dur = 0.3) {
  const f = { x, y, z, color, intensity, range, dur, t: 0, flash: true, on: 1, seed: 0 };
  LT.flashes.push(f); if (LT.flashes.length > 12) LT.flashes.shift(); return f;
}

const _sv = new THREE.Vector3(), _st = new THREE.Vector3();
function updateLights(dt, fx, fz) {
  // sun follows the focus; snap the shadow camera to its texels (no shadow edge crawl while following)
  const sun = LT.sun, ext = (sun.shadow.camera.right - sun.shadow.camera.left), texel = ext / sun.shadow.mapSize.x;
  const fy = G.hero ? G.hero.y : 0;
  _st.set(fx, fy, fz);
  // light-space axes
  const d = LT.sunDir, up = Math.abs(d.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const rx = _sv.crossVectors(up, d).normalize(), ry = new THREE.Vector3().crossVectors(d, rx);
  const u = _st.dot(rx), v = _st.dot(ry), us = Math.round(u / texel) * texel, vs = Math.round(v / texel) * texel;
  _st.addScaledVector(rx, us - u).addScaledVector(ry, vs - v);
  sun.target.position.copy(_st); sun.position.copy(_st).addScaledVector(d, 70); sun.target.updateMatrixWorld();
  // pool: rank by intensity / (1 + 0.02 d²) from the focus; keep owners (stickiness), fade in/out
  for (let i = LT.flashes.length - 1; i >= 0; i--) { const f = LT.flashes[i]; f.t += dt; f.on = Math.max(0, 1 - f.t / f.dur) ** 2; if (f.t >= f.dur) LT.flashes.splice(i, 1); }
  LT.timer -= dt;
  if (LT.timer <= 0) {
    LT.timer = 0.2;
    const cands = [];
    for (const s of LT.sources) if (s.on > 0.01 && s.intensity > 0) cands.push(s);
    for (const f of LT.flashes) cands.push(f);
    for (const s of cands) { const owned = LT.pool.some((p) => p.src === s); s._score = s.intensity * (s.flash ? 3 : 1) / (1 + 0.02 * dist2(s.x, s.z, fx, fz)) * (owned ? 1.3 : 1); }
    cands.sort((a, b) => b._score - a._score);
    const want = cands.slice(0, POOL);
    for (const p of LT.pool) if (p.src && !want.includes(p.src)) p.release = true;
    for (const s of want) { if (LT.pool.some((p) => p.src === s)) continue; const p = LT.pool.find((q) => !q.src); if (p) { p.src = s; p.k = s.flash ? 1 : 0; p.release = false; } }
  }
  const t = G.time;
  let mk = 0;
  for (const p of LT.pool) {
    const s = p.src;
    if (!s) { p.l.intensity = 0; continue; }
    const gone = p.release || (s.flash && s.on <= 0) || (!s.flash && !LT.sources.includes(s));
    p.k = gone ? Math.max(0, p.k - dt * 5) : Math.min(1, p.k + dt * 3);
    if (gone && p.k <= 0) { p.src = null; p.release = false; p.l.intensity = 0; continue; }
    const fl = s.flicker ? 0.86 + 0.1 * n1(t * 6.3, s.seed) + 0.06 * n1(t * 17, s.seed + 1) : 1;
    p.l.position.set(s.x, s.y, s.z); p.l.color.set(s.color); p.l.distance = s.range;
    p.l.intensity = s.intensity * (s.on === undefined ? 1 : s.on) * fl * p.k;
    if (mk < R.NL) { R.lightPos[mk].copy(p.l.position); R.lightCol[mk].set(p.l.color.r, p.l.color.g, p.l.color.b).multiplyScalar(p.l.intensity * 0.05); mk++; }
  }
  for (; mk < R.NL; mk++) R.lightCol[mk].set(0, 0, 0);
}

// ============================================================================================ particles
const MAXP = 1400;
const P = [];          // live particles
let PS = null;         // { add: {mesh, attrs}, alpha: {...} }
const SPR_VERT = `
attribute vec3 iPos; attribute vec4 iSize; attribute vec4 iCol; attribute vec4 iMisc;
uniform float uPx;
varying vec2 vUv; varying vec4 vCol; varying vec4 vMisc; varying float vTex;
void main(){
  vUv = position.xy; vCol = iCol; vMisc = iMisc;
  // never smaller than ~1.5 texels (2.2 for soft glows): below that the sprite fades instead (no sub-texel glitter)
  float minS = uPx * (iMisc.x < 0.5 ? 2.2 : 1.5);
  vec2 sz = max(iSize.xy, vec2(minS));
  vCol.a *= clamp((iSize.x * iSize.y) / (sz.x * sz.y), 0.0, 1.0);
  vTex = 2.0 * uPx / sz.x;                    // one texel in quad units (for minimum ring widths)
  vec2 q = position.xy; q.y += iSize.w;
  float c = cos(iSize.z), s = sin(iSize.z); q = vec2(q.x * c - q.y * s, q.x * s + q.y * c) * sz * 0.5;
  // flat (ground) quads map quad y to -z: +z flipped the winding and every flat ring/decal was back-face culled
  if (iMisc.w > 0.5) { gl_Position = projectionMatrix * viewMatrix * vec4(iPos + vec3(q.x, 0.0, -q.y), 1.0); }
  else { vec4 mv = viewMatrix * vec4(iPos, 1.0); mv.xy += q; gl_Position = projectionMatrix * mv; }
}`;
const SPR_FRAG = `
precision highp float; varying vec2 vUv; varying vec4 vCol; varying vec4 vMisc; varying float vTex;
float band(float a){ return floor(a * 4.0 + 0.35) / 4.0; }                      // 4 crisp steps instead of a smooth ramp
void main(){
  int type = int(vMisc.x + 0.5); vec2 p = vUv; float r = length(p), a = 0.0;
  if (type == 0) { a = smoothstep(1.0, 0.0, r); a = band(a * a); }                 // soft glow, stepped
  else if (type == 1) { a = step(max(abs(p.x), abs(p.y)), 0.8); }                // hard pixel spark
  else if (type == 2) { float w = max(max(0.06, vMisc.y), 1.5 * vTex); a = step(1.0 - w, r) * step(r, 1.0); a *= band(smoothstep(1.0 - w, 1.0 - 0.4 * w, r) * 0.5 + 0.5); } // ring, >= 1.5 texels
  else if (type == 4) { vec2 q = abs(p); float arm = max(step(q.y, 0.2 * (1.0 - q.x)), step(q.x, 0.2 * (1.0 - q.y))); a = max(arm, step(r, 0.34)) * step(max(q.x, q.y), 1.0); } // 4-point impact star
  else { a = band(smoothstep(1.0, 0.35, r)); }                                    // dust puff, stepped
  a *= vCol.a; if (a < 0.004) discard;
  gl_FragColor = vec4(vCol.rgb * a, a);
}`;
function makeSystem(scene, additive) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const mk = (n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAXP * n), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
  const attrs = { iPos: mk(3), iSize: mk(4), iCol: mk(4), iMisc: mk(4) };
  for (const k in attrs) g.setAttribute(k, attrs[k]);
  g.instanceCount = 0;
  const mat = new THREE.ShaderMaterial({
    vertexShader: SPR_VERT, fragmentShader: SPR_FRAG, transparent: true, depthWrite: false, depthTest: true, uniforms: { uPx: UPX },
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: additive ? THREE.OneFactor : THREE.OneFactor, blendDst: additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,     // never touch the character mask in alpha
  });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = additive ? 20 : 10; mesh.name = additive ? 'fxAdd' : 'fxAlpha';
  scene.add(mesh);
  return { mesh, g, attrs, n: 0 };
}
const UPX = { value: 0.04 };            // world units per texel (R.px), shared by both sprite systems
function initParticles(scene) { PS = { add: makeSystem(scene, true), alpha: makeSystem(scene, false) }; }

/** Low-level spawn. o: {vx,vy,vz, life, size, size1, col:[r,g,b], a, grav, drag, type, add, flat, rot, spin, ring} */
export function fxPart(x, y, z, o) {
  if (P.length >= MAXP * 2 - 4) return null;
  const p = { x, y, z, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, life: o.life || 0.6, t: 0, size: o.size || 0.2, size1: o.size1 === undefined ? (o.size || 0.2) : o.size1,
    col: o.col || [1, 0.8, 0.5], a: o.a === undefined ? 1 : o.a, grav: o.grav || 0, drag: o.drag || 0, type: o.type || 0, add: o.add !== false, flat: o.flat ? 1 : 0,
    rot: o.rot || 0, spin: o.spin || 0, ring: o.ring || 0, rise: o.rise || 0 };
  P.push(p); return p;
}
const rr = (a, b) => a + (b - a) * Math.random();
const sat01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export function fxSparks(x, y, z, n = 8, col = [1.6, 1.1, 0.5], o = {}) {
  const sp = o.speed || 5;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, e = rr(-0.2, 1), v = sp * rr(0.4, 1);
    fxPart(x, y, z, { vx: Math.cos(a) * v * Math.cos(e) + (o.dx || 0) * sp * 0.6, vy: Math.sin(e) * v + 1, vz: Math.sin(a) * v * Math.cos(e) + (o.dz || 0) * sp * 0.6, life: rr(0.18, 0.4), size: o.size || 0.09, size1: 0.02, col, type: 1, grav: 14, drag: 2 });
  }
  fxPart(x, y, z, { life: 0.12, size: (o.size || 0.09) * 9, size1: (o.size || 0.09) * 4, col: col.map((c) => c * 0.7), type: 0 });
}
export function fxDust(x, y, z, n = 6, o = {}) {
  const col = o.col || [0.62, 0.52, 0.4];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = (o.speed || 1.6) * rr(0.3, 1);
    fxPart(x + Math.cos(a) * 0.15, y + 0.08, z + Math.sin(a) * 0.15, { vx: Math.cos(a) * v + (o.vx || 0), vy: rr(0.3, 1.0), vz: Math.sin(a) * v + (o.vz || 0), life: rr(0.35, 0.7), size: o.size || 0.32, size1: (o.size || 0.32) * 2.2, col, a: o.a || 0.55, type: 3, add: false, drag: 3.5, grav: -0.4 });
  }
}
export function fxGlow(x, y, z, size, col, life = 0.25, o = {}) { return fxPart(x, y, z, Object.assign({ life, size, size1: o.size1 === undefined ? size * 0.4 : o.size1, col, type: 0 }, o)); }
/** Flat ring on the ground (telegraphs, shockwaves): radius r0 → r1 over dur. */
// round 3: lifted 0.1 u (was 0.06): flagstone relief rises above heightAt() and swallowed rings on paved road
export function fxRing(x, y, z, r0, r1, dur, col = [1.4, 0.5, 0.2], o = {}) { return fxPart(x, y + 0.1, z, { life: dur, size: r0 * 2, size1: r1 * 2, col, type: 2, flat: true, ring: o.width || 0.12, a: o.a || 1, add: o.add !== false }); }

const _hv = new THREE.Vector3();
/** 1–2 frame four-point impact star (contact frames, M-a); flat to the camera, never below ~1.5 texels. */
export function fxStar(x, y, z, size = 1.1, col = [2.6, 2.4, 2.0], life = 0.05) {
  const p = fxPart(x, y, z, { life, size, size1: size * 0.55, col, type: 4, rot: Math.random() < 0.5 ? 0 : Math.PI / 4 }); if (p) p.keep = true;
  fxGlow(x, y, z, size * 0.9, col.map((c) => c * 0.6), life * 1.6);
  return p;
}
/**
 * Spell / projectile impact burst (M-e), matching the projectile colours: kind 'fire' (orange/yellow flash, rising
 * embers, smoke, a scorch on the ground), 'ice' (cyan/white shards, a frost ring that lingers, cold mist), 'wind'
 * (pale green gust rings and swirling streaks, kicked dust), 'slash' (white star + steel sparks). scale ~1 for a hit,
 * 0.6 for a splash or a block, 1.4 for a power-4 ring. o: { dx, dz (travel direction), gy (ground height), light }.
 */
export function fxImpact(kind, x, y, z, scale = 1, o = {}) {
  const s = scale, px = R.px || 0.04, gy = o.gy !== undefined ? o.gy : (G.world ? G.world.heightAt(x, z) : y - 0.5), dx = o.dx || 0, dz = o.dz || 0;
  const light = o.light !== false;
  if (kind === 'fire') {
    fxGlow(x, y, z, 0.8 * s, [2.4, 2.0, 1.1], 0.06);
    fxGlow(x, y, z, 2.0 * s, [1.9, 0.62, 0.14], 0.24, { size1: 0.8 * s });
    for (let i = 0; i < Math.round(6 * s); i++) { const a = Math.random() * 6.283, r = rr(0.05, 0.4) * s; fxGlow(x + Math.cos(a) * r, y, z + Math.sin(a) * r, rr(0.4, 0.7) * s, i % 2 ? [2.2, 0.75, 0.2] : [2.4, 1.4, 0.35], rr(0.25, 0.4), { vy: rr(1.2, 2.4), vx: Math.cos(a) * 0.8, vz: Math.sin(a) * 0.8, size1: 0.08, drag: 2 }); }
    for (let i = 0; i < Math.round(16 * s); i++) { const a = Math.random() * 6.283, v = rr(1.5, 5) * s; fxPart(x, y, z, { vx: Math.cos(a) * v + dx * 2, vy: rr(1.5, 5), vz: Math.sin(a) * v + dz * 2, life: rr(0.45, 1.0), size: px * rr(1.6, 2.4), size1: px * 1.5, col: Math.random() < 0.5 ? [2.4, 1.5, 0.4] : [2.3, 0.8, 0.22], type: 1, grav: 5, drag: 1.8 }); }
    for (let i = 0; i < Math.round(5 * s); i++) fxPart(x + rr(-0.3, 0.3) * s, y + 0.2, z + rr(-0.3, 0.3) * s, { vx: rr(-0.4, 0.4), vy: rr(0.6, 1.3), vz: rr(-0.4, 0.4), life: rr(0.9, 1.5), size: 0.45 * s, size1: 1.2 * s, col: [0.22, 0.18, 0.16], a: 0.45, type: 3, add: false, drag: 1.5, grav: -0.3 });
    fxPart(x, gy + 0.1, z, { life: 3, size: 1.5 * s, size1: 1.7 * s, col: [0.07, 0.05, 0.04], a: 0.7, type: 3, add: false, flat: true });               // scorch
    fxRing(x, gy, z, 0.2, 1.7 * s, 0.26, [2.2, 0.85, 0.28], { width: 0.22 });
    if (light) fxLight(x, y, z, 0xff8030, 7 * s, 7, 0.35);
  } else if (kind === 'ice') {
    fxGlow(x, y, z, 0.8 * s, [1.9, 2.3, 2.6], 0.06);
    fxGlow(x, y, z, 1.8 * s, [0.45, 1.0, 1.9], 0.2, { size1: 0.6 * s });
    for (let i = 0; i < Math.round(14 * s); i++) { const a = Math.random() * 6.283, e = rr(0.1, 1.1), v = rr(2.5, 6) * s; fxPart(x, y, z, { vx: Math.cos(a) * v * Math.cos(e) + dx * 2, vy: Math.sin(e) * v + 1.5, vz: Math.sin(a) * v * Math.cos(e) + dz * 2, life: rr(0.3, 0.65), size: px * rr(2, 3.2), size1: px * 1.5, col: i % 3 ? [1.3, 1.9, 2.6] : [2.5, 2.5, 2.6], type: 1, grav: 16, drag: 1.5, rot: Math.PI / 4 }); }
    fxRing(x, gy, z, 0.3, 1.9 * s, 0.34, [1.3, 1.9, 2.5], { width: 0.24 });
    fxRing(x, gy, z, 1.0 * s, 1.15 * s, 1.6, [0.7, 1.1, 1.5], { width: 0.12, a: 0.6 });                                                       // frost rim that lingers
    fxPart(x, gy + 0.1, z, { life: 2.4, size: 1.6 * s, size1: 1.7 * s, col: [0.62, 0.8, 0.95], a: 0.5, type: 3, add: false, flat: true });         // frost on the ground
    for (let i = 0; i < Math.round(4 * s); i++) fxPart(x + rr(-0.4, 0.4) * s, y, z + rr(-0.4, 0.4) * s, { vx: rr(-0.5, 0.5), vy: rr(0.1, 0.5), vz: rr(-0.5, 0.5), life: rr(0.7, 1.1), size: 0.5 * s, size1: 1.2 * s, col: [0.8, 0.9, 1.0], a: 0.35, type: 3, add: false, drag: 2 });
    if (light) fxLight(x, y, z, 0x9fd8ff, 5 * s, 6, 0.3);
  } else if (kind === 'wind') {
    fxGlow(x, y, z, 1.3 * s, [0.8, 1.5, 0.95], 0.1);
    fxRing(x, gy, z, 0.3, 2.1 * s, 0.3, [1.0, 1.5, 1.1], { width: 0.1 });
    fxRing(x, gy, z, 0.2, 1.4 * s, 0.42, [0.8, 1.25, 0.9], { width: 0.08 });
    const n = Math.round(12 * s), spin = Math.random() * 6.283;
    for (let i = 0; i < n; i++) { const a = spin + i / n * 6.283, r = 0.35 * s, tv = 4.5 * s, ov = 2.2 * s; fxPart(x + Math.cos(a) * r, y - 0.2 + rr(-0.2, 0.4), z + Math.sin(a) * r, { vx: -Math.sin(a) * tv + Math.cos(a) * ov, vy: rr(0.2, 1.2), vz: Math.cos(a) * tv + Math.sin(a) * ov, life: rr(0.3, 0.5), size: px * 2.6, size1: px * 1.6, col: i % 2 ? [0.85, 1.6, 0.95] : [1.4, 1.9, 1.4], type: 1, drag: 3.5 }); }
    for (let i = 0; i < Math.round(5 * s); i++) { const a = spin + i / 5 * 6.283; fxGlow(x + Math.cos(a) * 0.5 * s, y - 0.1, z + Math.sin(a) * 0.5 * s, 0.55 * s, [0.5, 1.0, 0.6], 0.3, { vx: -Math.sin(a) * 3 * s, vz: Math.cos(a) * 3 * s, drag: 3, size1: 0.15 }); }
    fxDust(x, gy, z, Math.round(6 * s), { col: [0.72, 0.78, 0.6], speed: 3.2 * s, a: 0.45 });
  } else {
    fxStar(x, y, z, 1.0 * s);
    fxSparks(x, y, z, Math.round(8 * s), [1.8, 1.8, 1.9], { speed: 4.5, size: 0.08, dx, dz });
  }
}
function writeParticles(dt) {
  const sys = [PS.add, PS.alpha]; sys[0].n = 0; sys[1].n = 0;
  // M-d: particles in front of the hero (view space, inside a box around the body) fade to 20 % (dust, smoke) / 55 %
  // (big additive glows), so slam dust and spell glows never hide the hero; flat ground rings and decals (telegraphs,
  // shockwaves) and sparks stay as they are
  const h = G.hero, cam = R.cam, hk = !!(h && cam && !h.dead);
  let hx = 0, hy = 0, hz = 0, E = null;
  if (hk) { cam.updateMatrixWorld(); E = cam.matrixWorldInverse.elements; _hv.set(h.x, h.y, h.z).applyMatrix4(cam.matrixWorldInverse); hx = _hv.x; hy = _hv.y; hz = _hv.z; }
  for (let i = P.length - 1; i >= 0; i--) {
    const p = P[i]; p.t += dt;
    if (p.t >= p.life) { swapRemove(P, i); continue; }
    const k = Math.exp(-p.drag * dt); p.vx *= k; p.vy *= k; p.vz *= k; p.vy -= p.grav * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.spin * dt;
    const f = p.t / p.life, s = sys[p.add ? 0 : 1]; if (s.n >= MAXP) continue;
    const j = s.n++, A = s.attrs, sz = lerp(p.size, p.size1, f);
    let al = p.a * (p.type === 2 ? (1 - f) : (1 - f * f));
    if (hk && !p.mote && !p.keep && !p.flat && (!p.add || sz > 0.6)) {
      const vz = E[2] * p.x + E[6] * p.y + E[10] * p.z + E[14];
      if (vz > hz - 0.3) {
        const vx = E[0] * p.x + E[4] * p.y + E[8] * p.z + E[12], vy = E[1] * p.x + E[5] * p.y + E[9] * p.z + E[13], hr = sz * 0.5;
        const d = Math.max(Math.abs(vx - hx) - 0.38 - hr, hy - 0.15 - vy - hr, vy - hy - 1.5 - hr);
        if (d < 0.35) al *= lerp(p.add ? 0.55 : 0.2, 1, smooth(0, 0.35, d));
      }
    }
    A.iPos.array.set([p.x, p.y, p.z], j * 3); A.iSize.array.set([sz, sz, p.rot, 0], j * 4);
    A.iCol.array.set([p.col[0], p.col[1], p.col[2], al], j * 4); A.iMisc.array.set([p.type, p.ring, f, p.flat], j * 4);
  }
  for (const s of sys) {
    s.g.instanceCount = s.n; s.mesh.visible = s.n > 0;
    for (const k in s.attrs) { const a = s.attrs[k]; a.clearUpdateRanges(); a.addUpdateRange(0, s.n * a.itemSize); a.needsUpdate = true; }
  }
}

// ============================================================================================ trails
const TRAILS = new Map(), TSEG = 14, TMAX = 6;
let TR = null;
function initTrails(scene) {
  const g = new THREE.BufferGeometry(), nv = TMAX * TSEG * 2;
  const pos = new THREE.BufferAttribute(new Float32Array(nv * 3), 3), col = new THREE.BufferAttribute(new Float32Array(nv * 4), 4);
  pos.setUsage(THREE.DynamicDrawUsage); col.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', pos); g.setAttribute('color', col);
  const idx = []; for (let t = 0; t < TMAX; t++) for (let s = 0; s < TSEG - 1; s++) { const b = (t * TSEG + s) * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    vertexShader: 'attribute vec4 color; varying vec4 vC; void main(){ vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'precision highp float; varying vec4 vC; void main(){ float a = floor(vC.a * 4.0 + 0.5) / 4.0; if (a < 0.01) discard; gl_FragColor = vec4(vC.rgb * a, a); }',
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 21; mesh.name = 'fxTrails'; scene.add(mesh);
  TR = { g, pos, col, mesh };
}
/** Swing trail by key: push grip/tip points while the swing is active; the ribbon fades by itself afterwards. */
export function fxTrail(key, col = [1.5, 1.25, 0.9]) {
  let t = TRAILS.get(key);
  if (!t) { if (TRAILS.size >= TMAX) { const k0 = TRAILS.keys().next().value; TRAILS.delete(k0); } t = { pts: [], col, fade: 0 }; TRAILS.set(key, t); }
  t.col = col;
  return {
    push(ax, ay, az, bx, by, bz) { t.pts.unshift({ a: [ax, ay, az], b: [bx, by, bz], age: 0 }); if (t.pts.length > TSEG) t.pts.length = TSEG; t.live = true; },
    end() { t.live = false; },
  };
}
function writeTrails(dt) {
  const P3 = TR.pos.array, C4 = TR.col.array; P3.fill(0); C4.fill(0);
  let ti = 0;
  for (const [k, t] of TRAILS) {
    for (const q of t.pts) q.age += dt;
    while (t.pts.length && t.pts[t.pts.length - 1].age > 0.11) t.pts.pop();     // a swing trail fades in ~4–6 frames
    if (!t.pts.length && !t.live) { TRAILS.delete(k); continue; }
    for (let s = 0; s < TSEG; s++) {
      const q = t.pts[Math.min(s, t.pts.length - 1)]; if (!q) break;
      const b = (ti * TSEG + s) * 2, al = t.pts.length > 1 ? Math.max(0, 1 - s / (t.pts.length - 1)) * Math.max(0, 1 - q.age / 0.11) : 0;
      P3.set(q.a, b * 3); P3.set(q.b, b * 3 + 3);
      C4.set([t.col[0], t.col[1], t.col[2], al * 0.2], b * 4); C4.set([t.col[0], t.col[1], t.col[2], al], b * 4 + 4);
    }
    if (++ti >= TMAX) break;
  }
  TR.pos.needsUpdate = true; TR.col.needsUpdate = true; TR.mesh.visible = ti > 0;
}

// ============================================================================================ ambient + update
let moteAcc = 0;
export function updateFX(dt, fx, fz) {
  UPX.value = R.px || 0.04;
  updateLights(dt, fx, fz);
  updateReactions(dt);
  // warm dust motes drifting in the low sun around the focus (world-placed, not glued to the camera): one or two
  // texels, fading in and out over seconds, so they read as motes and never sparkle per pixel
  moteAcc += dt * 9;
  while (moteAcc > 1) {
    moteAcc -= 1;
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * 16, x = fx + Math.cos(a) * d, z = fz + Math.sin(a) * d;
    const y = (G.world ? G.world.heightAt(x, z) : 0) + rr(0.4, 3.2);
    const p = fxPart(x, y, z, { vx: rr(0.12, 0.35), vy: rr(-0.04, 0.1), vz: rr(-0.18, 0.08), life: rr(3, 5.5), size: (R.px || 0.04) * (Math.random() < 0.7 ? 1.5 : 2.2), col: [1.25, 0.95, 0.6], a: 0.32, type: 1 });
    if (p) p.mote = true;
  }
  // wisp static charge (m.staticT > 0, 0.45 s): crackle sparks jumping around it and a swelling blue-white glow
  if (G.monsters && dt > 0) for (const m of G.monsters) {
    if (m.kind !== 'wisp' || m.dead) continue;
    if (!(m.staticT > 0)) { m._stRing = 0; continue; }
    const k = sat01(1 - m.staticT / 0.45), y = m.y + (m.yOff || 0) + (m.fly || 0);
    if (!m._stRing) { m._stRing = 1; fxRing(m.x, y - 0.1, m.z, 1.8, 0.35, 0.45, [1.8, 2.2, 2.8], { width: 0.22 }); fxRing(m.x, y - 0.1, m.z, 1.2, 0.3, 0.45, [1.2, 1.6, 2.4], { width: 0.12 }); }
    fxGlow(m.x, y, m.z, 1.0 + 1.6 * k, [1.0, 1.5, 2.6].map((c) => c * (0.5 + 0.6 * k)), 0.05, { size1: 0.9 + 1.2 * k });
    if (Math.random() < dt * (60 + 120 * k)) { const a = Math.random() * 6.283, r = 0.3 + 0.35 * Math.random(); fxSparks(m.x + Math.cos(a) * r, y + (Math.random() - 0.5) * 0.6, m.z + Math.sin(a) * r, 2, [1.8, 2.2, 2.6], { speed: 2.5, size: 0.06 }); }
  }
  writeParticles(dt);
  writeTrails(dt);
}

// ============================================================================================ reactions (bus)
const ANIM = [];                       // light-source animations { src, t, target }
let coinTrailAcc = 0;
function updateReactions(dt) {
  for (let i = ANIM.length - 1; i >= 0; i--) {
    const A = ANIM[i]; A.t += dt;
    const u = Math.min(1, A.t / 0.6), b = smooth(0, 1, u) + 0.35 * Math.sin(Math.PI * u) * u;              // overshoot
    const af = Math.max(0, A.t - 0.6), fl = af < 1 ? 1 + 0.16 * Math.exp(-3.5 * af) * Math.sin(26 * af) : 1;  // decaying flicker
    A.src.intensity = A.target * b * fl;
    if (A.t < 1.3 && Math.random() < dt * 22) fxPart(A.x + rr(-0.35, 0.35), A.y + rr(0.2, 1.4), A.z + rr(-0.35, 0.35), { vy: rr(0.8, 1.8), life: rr(0.6, 1.1), size: (R.px || 0.04) * 1.5, col: [1.7, 1.25, 0.6], type: 1, a: 0.9, drag: 1 });
    if (A.t > 1.6) { A.src.intensity = A.target; ANIM.splice(i, 1); }
  }
  // magnet trail: coins being pulled toward the hero leave a short gold trail
  const h = G.hero; if (!h) return;
  coinTrailAcc += dt * 40;
  const n = Math.floor(coinTrailAcc); coinTrailAcc -= n;
  if (n > 0) for (const p of G.pickups) {
    if (p.kind !== 'coin' || p.t < 0.35) continue;
    const d2 = dist2(p.x, p.z, h.x, h.z); if (d2 > 1.5 * 1.5 || d2 < 0.2) continue;
    fxPart(p.x, p.y, p.z, { life: 0.16, size: (R.px || 0.04) * 1.6, col: [1.7, 1.25, 0.45], type: 1, a: 0.8 });
  }
}
const GOLD = [1.8, 1.35, 0.5];
function burstUp(x, y, z, n, col, o = {}) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, r = rr(0.1, o.r || 0.5);
    fxPart(x + Math.cos(a) * r, y + rr(0, o.h || 0.4), z + Math.sin(a) * r, { vx: Math.cos(a) * rr(0.2, 0.8), vy: rr(o.vy0 || 1.2, o.vy1 || 2.6), vz: Math.sin(a) * rr(0.2, 0.8), life: rr(0.45, o.life || 0.9), size: (R.px || 0.04) * rr(1.5, 2.4), col, type: 1, drag: 2, grav: o.grav || -0.5 });
  }
}
function initReactions() {
  // M-a: a sword hit gets a white impact star at the contact point (monster surface toward the hero) for 1–2 frames
  bus.on('hit', (e) => {
    const m = e.m, h = G.hero; if (!m || !h || e.kind !== 'sword') return;
    const dx = h.x - m.x, dz = h.z - m.z, l = Math.hypot(dx, dz) || 1, r = Math.min(m.r || 0.4, 0.8), y = m.y + (m.yOff || 0) + (m.fly || 0) + Math.min(m.h || 1, 2.2) * 0.55;
    if (m.boss) fxPart(m.x + dx / l * r, y, m.z + dz / l * r, { life: 0.05, size: 0.9, size1: 0.5, col: [1.8, 1.7, 1.5], type: 4 }); else fxStar(m.x + dx / l * r, y, m.z + dz / l * r, 1.15);
    fxSparks(m.x + dx / l * r, y, m.z + dz / l * r, 6, [2.0, 1.9, 1.7], { speed: 4, size: 0.08, dx: -dx / l, dz: -dz / l });
    // imp ember skin: a sword hit makes it flare (ember burst out of the body, hot glow, short light)
    if (m.kind === 'imp') {
      // round 2b: bigger, centred on the imp's far side (away from the hero) and thrown away from the blow
      const ux = -dx / l, uz = -dz / l, ex = m.x + ux * 0.45, ez = m.z + uz * 0.45;
      fxGlow(ex, y, ez, 2.6, [2.3, 0.85, 0.2], 0.22, { size1: 0.7 }); fxGlow(ex, y, ez, 1.1, [2.6, 1.9, 0.9], 0.08);
      for (let i = 0; i < 26; i++) { const a = Math.atan2(uz, ux) + (Math.random() - 0.5) * 2.4, v = 2 + Math.random() * 4.5; fxPart(ex, y + (Math.random() - 0.3) * 0.5, ez, { vx: Math.cos(a) * v, vy: 1.2 + Math.random() * 3.5, vz: Math.sin(a) * v, life: 0.45 + Math.random() * 0.6, size: (R.px || 0.04) * (2 + Math.random()), size1: (R.px || 0.04) * 1.5, col: Math.random() < 0.5 ? [2.5, 1.5, 0.4] : [2.4, 0.8, 0.2], type: 1, grav: 4, drag: 1.6 }); }
      fxRing(m.x, m.y, m.z, 0.3, 1.6, 0.25, [2.2, 0.8, 0.25], { width: 0.2 });
      fxLight(ex, y, ez, 0xff7a30, 6, 6, 0.3);
    }
  });
  // bow muzzle (round 2b): every hero arrow leaves with a short streak and sparks along its line, so a power-4 ring of
  // 8 arrows reads as a radial burst around the hero
  bus.on('shot', (e) => {
    const p = e.p; if (!p || p.owner !== 'hero' || p.kind !== 'arrow') return;
    const hv = Math.hypot(p.vx, p.vz) || 1, ux = p.vx / hv, uz = p.vz / hv;
    for (let k = 0; k < 3; k++) fxGlow(p.x + ux * 0.3 * k, p.y, p.z + uz * 0.3 * k, 0.5 - 0.1 * k, [1.6, 1.4, 0.9], 0.1, { vx: ux * 6, vz: uz * 6, drag: 6, size1: 0.1 });
    fxSparks(p.x, p.y, p.z, 3, [1.9, 1.6, 0.9], { speed: 3, size: 0.07, dx: ux, dz: uz });
  });
  // M9: enemy shots stopped by cover throw a bigger burst on the cover (star, sparks, stone chips, flash)
  bus.on('block', (e) => {
    const p = e.p; if (!p || p.owner !== 'enemy') return;
    // round 2b: about twice the size (star 1.5 u, 18 sparks, chips and a dust cloud, a stronger flash)
    const big = p.kind === 'golemBoulder' ? 1.6 : 1, hv = Math.hypot(p.vx, p.vz) || 1;
    fxStar(p.x, p.y, p.z, 1.5 * big, [2.5, 2.2, 1.7], 0.07);
    fxGlow(p.x, p.y, p.z, 1.8 * big, [1.6, 1.2, 0.7], 0.14);
    fxSparks(p.x, p.y, p.z, Math.round(18 * big), [2.2, 1.6, 0.8], { speed: 5.5, size: 0.11, dx: -p.vx / hv, dz: -p.vz / hv });
    fxDust(p.x, p.y - 0.3, p.z, Math.round(8 * big), { col: [0.62, 0.58, 0.52], size: 0.34, speed: 2, a: 0.7, vx: -p.vx / hv * 1.5, vz: -p.vz / hv * 1.5 });
    fxLight(p.x, p.y, p.z, 0xffd0a0, 4 * big, 5, 0.2);
  });
  bus.on('drop', (e) => { if (!G.world) return; const y = G.world.heightAt(e.x, e.z) + 0.5; if (e.kind === 'coin') fxSparks(e.x, y, e.z, 4, GOLD, { speed: 2.2, size: 0.07 }); else fxGlow(e.x, y, e.z, 0.9, e.kind === 'potion' ? [1.4, 0.4, 0.45] : e.kind === 'power' ? [1.6, 0.6, 0.3] : [1.2, 1.2, 1.4], 0.3); });
  bus.on('pickup', (e) => {
    const h = G.hero, p = e.p; if (!h) return;
    if (e.kind === 'coin' && p) { fxSparks(p.x, p.y, p.z, 5, GOLD, { speed: 2.4, size: 0.07 }); fxRing(h.x, h.y, h.z, 0.15, 0.7, 0.22, [1.5, 1.1, 0.4], { width: 0.25 }); }
    else if (e.kind === 'potion') { burstUp(h.x, h.y, h.z, 12, [1.7, 0.55, 0.6], { r: 0.6, h: 1.2 }); burstUp(h.x, h.y, h.z, 5, [1.8, 1.8, 1.8], { r: 0.5, h: 1.0 }); fxLight(h.x, h.y + 1, h.z, 0xff8080, 3, 5, 0.5); }
    else if (e.kind === 'power') { burstUp(h.x, h.y, h.z, 16, [1.9, 0.75, 0.3], { r: 0.4, vy0: 2.5, vy1: 4.5, life: 0.7 }); fxRing(h.x, h.y, h.z, 0.4, 2.2, 0.45, [1.6, 0.7, 0.3], { width: 0.18 }); fxLight(h.x, h.y + 1, h.z, 0xff9040, 4, 6, 0.5); }
    else if (e.kind === 'skill' && p) { burstUp(h.x, h.y, h.z, 14, [1.5, 1.5, 1.7], { r: 0.35, vy0: 2, vy1: 4, life: 0.8 }); fxLight(h.x, h.y + 1, h.z, 0xfff0d0, 4, 6, 0.6); }
  });
  bus.on('checkpoint', (e) => {
    const W = G.world; if (!W) return;
    const src = W.lights.find((l) => l.kind === 'shrine' && l.cp === e.i), cp = W.checkpoints[e.i];
    if (src) { const old = ANIM.find((a) => a.src === src); if (!old) ANIM.push({ src, t: 0, target: 6, x: cp ? cp.x : src.x, y: cp ? cp.y : src.y - 1, z: cp ? cp.z : src.z }); src.intensity = 0; }
    if (cp) burstUp(cp.x, cp.y, cp.z, 18, [1.7, 1.25, 0.55], { r: 0.8, h: 0.3, vy0: 1.5, vy1: 3.5, life: 1.2 });
  });
}
/** Light pool use (for __check). */
export function lightInfo() { return { pool: LT.pool.filter((p) => p.src).length, size: LT.pool.length, sources: LT.sources.length, flashes: LT.flashes.length, animating: ANIM.length }; }
export const fxCount = () => P.length;
