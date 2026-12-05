// Characters from instanced parts (scenewright-procedural recipes/instanced-part-characters.md): one InstancedMesh per part
// kind, poses as chains of matrices, per-instance tint and hit flash, shatter by capturing the pose.
// Motion style: action anime (scenewright-animation game-feel.md §2): short anticipation, snap, hold the end pose.
//
// API for other modules:
//   new PartBatch(build(S), cap, {shadow, rad}) / batch.put(mat4, flash, tint)
//   makeKit(name, partsDef) → kit   partsDef = { part: { build(S), cap, shadow?, rad? } }   (KITS[name] = kit)
//   registerPoser(kind, fn(kit, m, M) → root matrix) and poseMonster(kind, m)   (slime is the worked example)
//   poseHero(h) — reads h.state / h.stateT / h.phase / h.weapon ...; writes RIGOUT.{grip, tip, hand, chest}
//   shatter(poseFn, e, [ix, iy, iz], opts) — run a pose once with a capture hook → debris pieces
//   beginParts() / endParts() each rendered frame; updateDebris(dt, heightAt)
import * as THREE from 'three';
import { G, bus, PI, TAU, HPI, clamp, lerp, sat, smooth, easeOut, easeIn, easeInOut, swapRemove, angDiff } from './state.js';
import { Soup, L, C, mixC, mulC, gDome } from './soup.js';
import { COL, MAT } from './look.js';

let CAPTURE = null, SCENE = null;
export function setActorScene(scene) { SCENE = scene; }

export class PartBatch {
  constructor(build, cap, o = {}) {
    const S = new Soup(); build(S); const geo = S.build();
    this.cap = cap; this.n = 0; this.rad = o.rad || 0.1; this.name = o.name || '';
    const m = this.mesh = new THREE.InstancedMesh(geo, MAT.inst, cap);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.flash = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1); this.flash.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aFlash', this.flash);
    m.frustumCulled = false; m.castShadow = o.shadow !== false; m.receiveShadow = true; m.count = 0; m.name = 'parts:' + this.name;
    if (SCENE) SCENE.add(m);
    PartBatch.all.push(this);
  }
  put(mat, flash = 0, tint = null) {
    if (CAPTURE) { CAPTURE(this, mat, tint); return; }
    if (this.n >= this.cap) { PartBatch.overflow++; return; }
    const i = this.n++;
    mat.toArray(this.mesh.instanceMatrix.array, i * 16);
    const c = this.mesh.instanceColor.array;
    if (tint) { c[i * 3] = tint[0]; c[i * 3 + 1] = tint[1]; c[i * 3 + 2] = tint[2]; } else { c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = 1; }
    this.flash.array[i] = flash;
  }
  end() {
    const m = this.mesh; m.count = this.n; m.visible = this.n > 0;
    if (this.n) for (const a of [m.instanceMatrix, m.instanceColor, this.flash]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true; }
  }
}
PartBatch.all = []; PartBatch.overflow = 0;
export function beginParts() { for (const b of PartBatch.all) b.n = 0; }
export function endParts() { for (const b of PartBatch.all) b.end(); }

const _rq = new THREE.Quaternion(), _re = new THREE.Euler(), _rv = new THREE.Vector3(), _rs = new THREE.Vector3(), _rm = new THREE.Matrix4();
export const MS = []; for (let i = 0; i < 40; i++) MS.push(new THREE.Matrix4());
/** out = parent × T(p) × R(rx, ry, rz, 'XYZ') × S(s). */
export function xf(out, parent, px, py, pz, rx, ry, rz, sx = 1, sy = 1, sz = 1) {
  _rq.setFromEuler(_re.set(rx, ry, rz, 'XYZ')); _rm.compose(_rv.set(px, py, pz), _rq, _rs.set(sx, sy, sz));
  if (parent) out.multiplyMatrices(parent, _rm); else out.copy(_rm); return out;
}
/** Hit flash as a near-white pulse: any live flash value reads full white for its first frames, then fades fast
 * (feedback.md §7: a faint emissive tint does not read at pixel size). */
export const flashK = (f) => (f > 0 ? Math.min(1, 0.3 + f * 6) : 0);
/** Hit-stop shake of the victim (game-feel §6): a fast sideways jitter over the first 0.1 s of REAL time after the hit
 * (m._hitRT, set on the 'hit' event), so it plays while the world is frozen. Returns a world-space offset. */
export function hitShake(m, amp = 0.07) { const d = G.realTime - (m._hitRT === undefined ? -9 : m._hitRT); return d >= 0 && d < 0.1 ? Math.sin(d * 150) * amp * (1 - d / 0.1) : 0; }
/** Real-time hold of the attacker pose on a sword hit (M-a): light 75 ms, heavy 95 ms. */
const FREEZE = { sword: 0.075, heavy: 0.095 };
let HOOKED = false;
function hookReactions() {
  if (HOOKED) return; HOOKED = true;
  bus.on('hit', (e) => {
    const m = e.m; if (m) m._hitRT = G.realTime;
    const h = G.hero;
    if (h && e.kind === 'sword' && h.state === 'swing') { h._frzRT = G.realTime; h._frzU = h.swingT || 0; h._frzD = m && m.boss ? FREEZE.heavy : FREEZE.sword; }
  });
  // M9: an enemy shot stopped by cover near the hero makes the hero duck and flinch away from the impact
  bus.on('block', (e) => {
    const h = G.hero, p = e.p; if (!h || !p || p.owner !== 'enemy' || h.dead) return;
    const dx = p.x - h.x, dz = p.z - h.z; if (dx * dx + dz * dz > 4.5 * 4.5) return;
    G.stats.ducks = (G.stats.ducks || 0) + 1; h._duckT = G.time; h._duckS = (dx * Math.cos(h.yaw) - dz * Math.sin(h.yaw)) > 0 ? -1 : 1;
  });
}
export const RIGOUT = { grip: new THREE.Vector3(), tip: new THREE.Vector3(), hand: new THREE.Vector3(), handL: new THREE.Vector3(), chest: new THREE.Vector3(), head: new THREE.Vector3() };

// ============================================================================================ kits
export const KITS = {};
export function makeKit(name, partsDef) {
  const k = {};
  for (const part in partsDef) { const d = partsDef[part]; k[part] = new PartBatch(d.build, d.cap || 40, { shadow: d.shadow !== false, rad: d.rad || 0.12, name: `${name}.${part}` }); }
  KITS[name] = k; return k;
}
const POSERS = {};
export function registerPoser(kind, fn) { POSERS[kind] = fn; }
/** Draw one monster with its registered pose function; returns its root matrix (or null). */
export function poseMonster(kind, m) {
  const f = POSERS[kind]; if (!f) return null;
  // slowed by ice (m.slowT > 0, never a boss; user notes 2026-11-27): the monster's own animation clock runs at 45 %
  // (idle wobble, breathing, flaps: a slow-motion feel on top of the slower walk) and a cool tint. The clock keeps its
  // lag afterwards (no jump back), so the pose never pops.
  const slow = m.slowT > 0 && !m.boss, g = G.time;
  if (m._clk === undefined || m._clkG === undefined || g < m._clkG) { m._clk = g; m._clkG = g; }
  m._clk += (g - m._clkG) * (slow ? 0.45 : 1); m._clkG = g;
  if (!slow && m._clk === g) return f(KITS[m.kit || kind], m, MS);
  const tint0 = m.tint, tc = m.tint || [1, 1, 1];
  G.time = m._clk; if (slow) m.tint = [tc[0] * 0.55, tc[1] * 0.92, tc[2] * 1.9];
  try { return f(KITS[m.kit || kind], m, MS); } finally { G.time = g; m.tint = tint0; }
}
export function hasPoser(kind) { return !!POSERS[kind]; }

export function initKits() {
  hookReactions();
  const W = [1, 1, 1];
  // ---------------- hero: red cloak and scarf, light armour, dark hair. Limbs share one batch (tinted per part).
  const cloak = COL.red, steel = COL.steel, lea = COL.leather;
  makeKit('hero', {
    pelvis: { cap: 2, rad: 0.14, build: (S) => {
      S.box(0.34, 0.2, 0.23, 0, -0.02, 0, mulC(COL.clothB, 0.75), { l: L.cloth });
      S.box(0.37, 0.07, 0.25, 0, 0.07, 0, lea, {}); S.box(0.09, 0.08, 0.04, 0, 0.07, 0.13, COL.gold, { l: L.metal, rough: 0.4 });
      S.box(0.3, 0.2, 0.05, 0, -0.14, 0.11, mulC(COL.clothB, 0.6), { l: L.cloth });              // tabard flap
    } },
    torso: { cap: 2, rad: 0.2, build: (S) => {
      S.box(0.38, 0.44, 0.24, 0, 0.22, 0, mulC(COL.cloth, 0.92), { l: L.cloth });
      S.box(0.36, 0.3, 0.06, 0, 0.27, 0.12, steel, { l: L.metal, rough: 0.38 });                // breastplate
      S.box(0.2, 0.12, 0.07, 0, 0.32, 0.15, mulC(steel, 1.12), { l: L.metal, rough: 0.35 });
      for (const s of [-1, 1]) S.box(0.16, 0.12, 0.26, s * 0.24, 0.42, 0, mulC(steel, 0.9), { l: L.metal, rough: 0.4, r: [0, 0, s * -0.3] }); // pauldrons
      S.box(0.3, 0.1, 0.27, 0, 0.47, 0, cloak, { l: L.cloth });                                  // scarf wrap
      S.box(0.06, 0.4, 0.04, 0.1, 0.22, 0.13, lea, { r: [0, 0, 0.6] });                           // strap
    } },
    head: { cap: 2, rad: 0.2, build: (S) => {
      S.box(0.3, 0.3, 0.28, 0, 0.17, 0.01, COL.skin, { jit: 0.02 });
      S.box(0.33, 0.12, 0.31, 0, 0.32, -0.01, COL.hair, {}); S.box(0.33, 0.24, 0.1, 0, 0.21, -0.12, COL.hair, {});
      for (const [x, y, z, rz] of [[-0.08, 0.4, 0.04, 0.5], [0.05, 0.42, -0.02, -0.3], [0.13, 0.37, 0.06, -0.8], [-0.14, 0.35, -0.06, 0.9]]) S.box(0.09, 0.14, 0.09, x, y, z, COL.hair, { r: [0.3, 0, rz] });
      S.box(0.32, 0.05, 0.3, 0, 0.27, 0.01, cloak, { l: L.cloth });                                // headband
      for (const s of [-1, 1]) S.box(0.05, 0.07, 0.02, s * 0.07, 0.16, 0.15, COL.black, { jit: 0 });
      S.box(0.05, 0.02, 0.02, 0, 0.07, 0.15, mulC(COL.skin, 0.7), { jit: 0 });
    } },
    limb: { cap: 8, rad: 0.07, shadow: false, build: (S) => { S.box(1, 1, 1, 0, -0.5, 0, W, { jit: 0, l: L.cloth }); S.box(1.12, 0.14, 1.12, 0, -0.08, 0, mulC(W, 0.82), { jit: 0, l: L.cloth }); } },
    boot: { cap: 2, rad: 0.08, shadow: false, build: (S) => {
      S.box(0.12, 0.3, 0.13, 0, -0.15, 0, mulC(COL.clothB, 0.6), { l: L.cloth });
      S.box(0.14, 0.17, 0.15, 0, -0.33, 0, lea, {}); S.box(0.14, 0.08, 0.24, 0, -0.38, 0.05, mulC(lea, 0.8), {});
      S.box(0.15, 0.04, 0.16, 0, -0.22, 0, mulC(steel, 0.9), { l: L.metal, rough: 0.4 });
    } },
    cloak: { cap: 4, rad: 0.15, build: (S) => {
      // one hanging panel, origin at its top edge, length 1 (scaled per segment)
      S.box(1, 1, 0.05, 0, -0.5, 0, cloak, { l: L.cloth, jit: 0 }); S.box(1.02, 0.08, 0.06, 0, -0.97, 0, mulC(cloak, 0.7), { l: L.cloth, jit: 0 });
      S.box(0.08, 0.9, 0.06, 0.4, -0.5, 0.004, COL.gold, { jit: 0, l: L.cloth });
    } },
    scarf: { cap: 4, rad: 0.05, shadow: false, build: (S) => { S.box(0.12, 0.05, 1, 0, 0, -0.5, cloak, { l: L.cloth, jit: 0 }); } },
    sword: { cap: 1, rad: 0.06, shadow: false, build: (S) => {
      S.box(0.045, 0.2, 0.045, 0, 0.0, 0, lea, {}); S.box(0.07, 0.06, 0.07, 0, -0.12, 0, COL.gold, { l: L.metal, rough: 0.4 });
      S.box(0.26, 0.05, 0.07, 0, 0.12, 0, COL.gold, { l: L.metal, rough: 0.35 });
      S.box(0.075, 0.82, 0.022, 0, 0.56, 0, mulC(steel, 1.15), { l: L.metal, rough: 0.25 }); S.box(0.025, 0.7, 0.03, 0, 0.52, 0, mulC(steel, 0.8), { l: L.metal, rough: 0.3 });
      S.cone(0.04, 0.12, 0, 1.03, 0, mulC(steel, 1.15), { n: 4, l: L.metal, rough: 0.25, rz: 0.012 });
    } },
    bow: { cap: 1, rad: 0.08, shadow: false, build: (S) => {
      let p = [0, -0.55, 0];
      for (let i = 1; i <= 8; i++) { const t = i / 8 * 2 - 1, q = [0, t * 0.55, (1 - t * t) * 0.2]; S.seg(p, q, 0.028, 0.028, COL.woodL, { n: 4, l: L.wood }); p = q; }
      S.box(0.06, 0.16, 0.08, 0, 0, 0.2, lea, {});
      S.seg([0, -0.55, 0], [0, 0.55, 0], 0.008, 0.008, COL.white, { n: 3, jit: 0 });
    } },
    staff: { cap: 1, rad: 0.08, shadow: false, build: (S) => {
      S.seg([0, -0.55, 0], [0, 1.0, 0], 0.035, 0.03, COL.woodD, { n: 6, l: L.wood });
      S.box(0.08, 0.12, 0.08, 0, 0.35, 0, COL.gold, { l: L.metal, rough: 0.4 });
      for (let k = 0; k < 4; k++) { const a = k * HPI; S.seg([0, 0.98, 0], [Math.cos(a) * 0.1, 1.16, Math.sin(a) * 0.1], 0.02, 0.015, COL.gold, { n: 4, l: L.metal, rough: 0.4 }); }
      S.ico(0.075, 0, 1.13, 0, [1.1, 0.9, 0.7], { d: 1, emis: 0.5, jit: 0 });
    } },
  });

  // ---------------- slime: the worked example of a monster kit (monsters.js registers its behaviour)
  makeKit('slime', {
    body: { cap: 40, rad: 0.32, build: (S) => {
      S.add(gDome(10, 5), { s: [0.5, 0.48, 0.5], p: [0, 0, 0], c: COL.slime, smooth: true, rough: 0.28, jit: 0, emis: 0.01, c2: [COL.slimeD[0], COL.slimeD[1], COL.slimeD[2], (v) => smooth(0.25, 0, v.y)] });
      S.cyl(0.5, 0.05, 0, 0, 0, COL.slimeD, { n: 10, rough: 0.3, rt: 0.96 });
      S.ico(0.16, 0.05, 0.18, -0.04, mulC(COL.slimeD, 0.7), { d: 1, rough: 0.4, sc: [1, 0.8, 1] });
      for (const s of [-1, 1]) { S.box(0.08, 0.11, 0.03, s * 0.13, 0.24, 0.43, COL.black, { jit: 0, r: [-0.35, 0, 0] }); S.box(0.03, 0.03, 0.02, s * 0.12 + 0.015, 0.27, 0.452, COL.white, { jit: 0, r: [-0.35, 0, 0] }); }
      S.box(0.12, 0.03, 0.02, 0, 0.13, 0.47, mulC(COL.slimeD, 0.4), { jit: 0, r: [-0.6, 0, 0] });
    } },
  });
  registerPoser('slime', poseSlime);
}

// ============================================================================================ hero pose
const K_HERO = () => KITS.hero;
/** Blend time back to idle/run after each action (s); actions not listed snap. */
const BLEND_FROM = { bow: 0.18, swing: 0.14, hurt: 0.12 };      // cast has its own follow-through layer (castFT)
const TINT = { sleeve: mulC(COL.cloth, 0.95), glove: COL.leather, thigh: mulC(COL.clothB, 0.7) };
const _v = new THREE.Vector3();

/**
 * Hero pose. Reads: h.x,y,z, yaw, state ('idle'|'run'|'roll'|'swing'|'bow'|'cast'|'hurt'|'dead'), stateT, phase,
 * speedK (0..1 of run speed), combo (0 = A, 1 = B), swingT (0..1 over the swing), drawK, castK, weapon, flash,
 * hidden (i-frame flicker), cloak/scarf springs (h.cloakA, h.scarfA), lean, bank.
 */
export function poseHero(h) {
  const K = K_HERO(), M = MS, st0 = h.state, t0 = h.stateT || 0;
  // the hurt reaction must be seen: no i-frame blink during the hurt pose, and a white flash over its first 0.1 s
  if (h.hidden && st0 !== 'hurt') return null;
  const fl = Math.max(flashK(h.flash || 0), st0 === 'hurt' ? 1 - sat(t0 / 0.1) : 0);
  // facing shown on screen turns at ≤ 95 rad/s: a 180° flip (roll back↔front) gets an in-between frame, never a snap
  const now = G.time, dtp = clamp(now - (h._pt === undefined ? now : h._pt), 0, 0.1); h._pt = now;
  if (h._dy === undefined || h.dead) h._dy = h.yaw; else h._dy += clamp(angDiff(h._dy, h.yaw), -95 * dtp, 95 * dtp);
  const st = h.state, t = h.stateT || 0, run = st === 'run' ? clamp(h.speedK || 0, 0, 1) : (st === 'cast' ? clamp(h.speedK || 0, 0, 1) * 0.5 : 0);
  const ph = h.phase || 0, sw = Math.sin(ph), cw = Math.cos(ph);
  // defaults: confident idle (weight on one leg, breathing)
  const breath = Math.sin(G.time * 2.2) * 0.012;
  let rootRX = 0, rootRZ = 0, rootY = 0, pivot = 0, pivotZ = 0;
  let hipY = 0.86 + breath * 0.5, leanX = 0.03, twist = 0, roll = 0.05, chestX = 0, chestY = 0.1, headX = 0, headY = -0.12;
  let thL = -0.05, thR = 0.08, knL = 0.12, knR = 0.05, thZL = 0.05, thZR = -0.04;
  let shL = 0.1, shR = 0.05, shZL = 0.18, shZR = -0.2, elL = -0.35, elR = -0.45, shYL = 0, shYR = 0;
  let wRX = PI * 0.72, wRY = 0, wRZ = 0;     // weapon in the right hand: blade down-forward while relaxed
  let bowK = 0, staffUp = 0;
  if (run > 0.01) {
    // run cycle (round 3, M7): block characters at pixel size need ~1.5x the usual amplitudes, so the lean, the bob
    // and the arm pump read at play zoom from behind as well as from the side: lean 0.5 + chest 0.2 (~40° total),
    // bob 0.17 u high at the passing pose, side sway (roll) and pelvis/chest counter-turn, arms held out from the
    // body (shZ) so their swing shows past the torso, high knees
    const k = run, plant = Math.abs(cw);
    hipY = 0.86 - 0.1 * k + plant * 0.17 * k; leanX = 0.03 + 0.5 * k; twist = sw * 0.32 * k; roll = cw * 0.12 * k;
    chestY = -sw * 0.3 * k; chestX = 0.2 * k; headX = -0.42 * k; headY = sw * 0.08 * k;
    thL = lerp(thL, -sw * 1.45 - 0.25, k); thR = lerp(thR, sw * 1.45 - 0.25, k);
    // knee bend leads the thigh by ~50°: the recovering leg is tucked high at the passing pose (no straight-legged
    // "march" frame where both legs hang down together)
    const kp = Math.sin(ph + 0.9);
    knL = lerp(knL, Math.max(0, kp) * 2.1 + 0.3, k); knR = lerp(knR, Math.max(0, -kp) * 2.1 + 0.3, k);
    shL = lerp(shL, sw * 1.6 - 0.15, k); shR = lerp(shR, -sw * 1.15 + 0.3, k); elL = lerp(elL, -1.35 - 0.45 * Math.max(0, -sw), k); elR = lerp(elR, -1.35 - 0.35 * Math.max(0, sw), k);
    shZL = lerp(shZL, 0.45, k); shZR = lerp(shZR, -0.45, k);
    wRX = lerp(wRX, PI * 0.62, k);
  }
  // cast follow-through (round 2b, M-b): a timeline from the release that outlives the 0.2 s castRel window:
  // 0–0.045 snap, hold the release pose to 0.15, recoil step 0.15–0.3, eased settle into idle/run 0.3–0.62
  if (st === 'cast' && h.castRel) h._relT0 = G.time - (h.castRelT || 0);
  else if (st !== 'idle' && st !== 'run') h._relT0 = undefined;
  const castFT = h._relT0 === undefined ? -1 : G.time - h._relT0;
  if (castFT > 0.62) h._relT0 = undefined;
  const castLike = st === 'cast' || (castFT >= 0 && castFT <= 0.62);
  const B0 = castLike && st !== 'cast' ? [hipY, leanX, twist, roll, chestX, chestY, headX, headY, thL, thR, knL, knR, thZL, thZR, shL, shR, shZL, shZR, elL, elR, shYL, shYR, wRX, wRY, wRZ] : null;
  if (st === 'swing') {
    // swing A: right → left; B: left → right. 0–0.22 anticipation (coil), 0.22–0.47 snap, then hold the end pose.
    // M-a: on a sword hit the pose holds at the contact frame for 75 ms of real time (the attacker freezes with the
    // world), leaning into the blow
    const frz = h._frzRT !== undefined && G.realTime - h._frzRT < (h._frzD || 0.075);
    const u = frz ? h._frzU : (h.swingT || 0), dir = h.combo ? -1 : 1, coil = 1.25 * dir, endA = -1.35 * dir;
    let tw;
    if (u < 0.22) tw = lerp(h.swingFrom === undefined ? 0 : h.swingFrom, coil, easeOut(u / 0.22));
    else if (u < 0.47) tw = lerp(coil, endA, 1 - Math.pow(1 - (u - 0.22) / 0.25, 4));
    else tw = endA + Math.sin(sat((u - 0.47) / 0.53) * PI) * 0.06 * dir;
    twist = tw * 0.55; chestY = tw * 0.6; leanX = 0.18 + (u > 0.22 && u < 0.6 ? 0.12 : 0) + (frz ? 0.1 : 0); hipY = 0.8 - (frz ? 0.03 : 0); roll = 0;
    thL = -0.55; knL = 0.7; thR = 0.35; knR = 0.35; thZL = 0.1; thZR = -0.1;
    shR = -1.42 + (h.combo ? -0.25 : 0.05); shZR = -0.15; elR = -0.15; shYR = 0;
    wRX = PI * 0.96 + (h.combo ? -0.12 : 0.05); wRZ = 0; wRY = 0;    // blade continues the arm outward (flat slash)
    shL = -0.4; shZL = 0.6; elL = -0.9; headY = -tw * 0.3;
  } else if (st === 'roll') {
    // tuck and spin: one forward somersault over the roll, pivot at the hips
    // round 2: a solid tucked ball (hips down to 0.5, knees to the chest, arms hugging the shins) spinning about its
    // own centre, which stays above the ground (the old pivot sank the head into the road: a ghost blob mid-roll);
    // tuck in over the first 14 %, open over the last 16 %
    const u = sat(t / 0.32), tk = smooth(0, 0.14, u) * (1 - smooth(0.84, 1, u)), f = easeInOut(sat((u - 0.05) / 0.85));
    pivot = 0.62; pivotZ = 0.22 * tk; rootRX = f * TAU; rootY = 0.1 * Math.sin(u * PI);
    hipY = lerp(0.86, 0.5, tk); leanX = lerp(0.2, 1.25, tk); chestX = 0.45 * tk; headX = 0.7 * tk; roll = 0;
    thL = thR = lerp(-0.4, -2.3, tk); knL = knR = lerp(0.5, 2.5, tk); thZL = 0.08; thZR = -0.08;
    shL = shR = lerp(-0.6, -1.35, tk); elL = elR = lerp(-0.8, -1.7, tk); shZL = 0.12; shZR = -0.12; wRX = PI * 0.3;
  } else if (st === 'bow') {
    // archer stance: torso turned side-on, left arm holds the bow forward, right hand pulls past the chin, elbow high
    // M-c: the release snaps (40 ms): the string hand flies back and out past the ear, the bow arm kicks up, the
    // torso recoils back, then everything settles over 0.2 s while the end pose holds
    const dk = clamp(h.drawK === undefined ? 1 : h.drawK, 0, 1), rt = h.released ? (h.releaseT || 0) : -1;
    const rel = rt >= 0 ? easeOut(sat(rt / 0.04)) : 0, kick = rel * (1 - smooth(0.05, 0.26, rt));
    twist = 0.55 + 0.12 * dk + 0.12 * kick; chestY = 0.45 + 0.12 * kick; leanX = 0.08 - 0.06 * dk - 0.22 * kick; chestX = -0.1 * kick; hipY = 0.84; headY = -0.95; headX = -0.15 * kick;
    thL = -0.35; knL = 0.3; thR = 0.3 + 0.15 * kick; knR = 0.2; thZL = 0.12; thZR = -0.12;
    shL = -1.55 - 0.4 * kick; shZL = 0.05; elL = -0.05 - 0.25 * kick; shYL = -0.5; bowK = 1;
    shR = lerp(lerp(-1.25, -1.6, dk), -1.05, rel); shZR = lerp(lerp(-0.2, 0.45, dk), 0.95, rel) - 0.35 * (1 - kick) * rel;
    elR = lerp(lerp(-1.0, -2.4, dk), -0.35, rel); shYR = lerp(0.6 * dk, 1.0, rel);
  } else if (castLike) {
    // round 3 (M-b): progress from the hero state (h.cast.t / h.cast.total, else h.castK), so the pose fits any cast
    // time (0.7 s fire/ice, 0.5 s whirlwind). Wind-up over the first 35 % (crouch, staff up in the right hand, the
    // off hand pushed forward holding the orb), then the charge holds and trembles harder. Release (h.castRel, 0.2 s):
    // the off hand thrusts forward straight in 45 ms, the body snaps in then recoils a step back (back foot steps
    // out, staff arm swings back); after it the pose blends back to idle (BLEND_FROM below), no snap.
    const rel = st !== 'cast' || !!h.castRel, relT = rel ? Math.max(0, castFT) : -1;
    const k = rel ? 1 : sat(h.cast && h.cast.total ? h.cast.t / h.cast.total : (h.castK || 0));
    const w = rel ? 1 : easeOut(sat(k / 0.35)), pulse = rel ? 0 : Math.sin(G.time * 22) * 0.03 * k * k;
    const snap = rel ? easeOut(sat(relT / 0.045)) : 0, rec = rel ? smooth(0.15, 0.3, relT) : 0, fwd = snap * (1 - rec);
    leanX = 0.14 * w + 0.08 * k + 0.32 * fwd - 0.18 * rec; chestX = 0.08 * w + 0.12 * fwd - 0.12 * rec; headX = -0.12 + 0.1 * fwd; twist = 0.22 * w - 0.3 * snap; chestY = 0.18 * w - 0.25 * snap;
    hipY = 0.86 - 0.14 * w - 0.03 * k + pulse + 0.04 * fwd - 0.05 * rec;
    shR = -1.2 - 0.45 * k + 0.55 * rec; shZR = 0.25; elR = -0.6 + 0.2 * rec; staffUp = 1;
    shL = lerp(-1.3 - 0.2 * k, -1.62, snap); shZL = lerp(-0.05, 0.02, snap); shYL = 0.15 * (1 - snap); elL = lerp(-0.35 + 0.3 * k, 0.02, snap);
    if (run < 0.01 || st === 'cast') { thL = lerp(-0.55 * w, -0.5, rec); knL = lerp(0.75 * w, 0.45, rec); thR = lerp(0.4 * w, 0.75, rec); knR = lerp(0.55 * w, 0.5, rec); thZL = 0.12; thZR = -0.12; }
    wRX = PI * 0.02; wRY = 0; wRZ = -0.25;
  } else if (st === 'hurt') {
    // snapped back hard on the hit frame (no blend in), recovering over 0.28 s; knees buckle
    const k = 1 - easeIn(sat(t / 0.28));
    leanX -= 0.7 * k; chestX -= 0.4 * k; headX -= 0.6 * k; shL -= 1.2 * k; shR -= 1.2 * k; shZL += 0.9 * k; shZR -= 0.9 * k; elL -= 0.6 * k; elR -= 0.6 * k;
    hipY -= 0.12 * k; thL -= 0.3 * k; knL += 0.6 * k; thR += 0.25 * k; knR += 0.4 * k;
  } else if (st === 'dead') {
    const u = easeIn(sat(t / 0.45)); rootRZ = u * HPI * 0.98; rootY = -0.05 * u; pivot = 0.12;
    headX = -0.3 * u; shZL = 1.2 * u; shZR = -0.4 * u; knL = 0.6 * u; thR = -0.4 * u;
  }
  if (B0) {
    // settle: ease from the follow-through pose back to the idle/run pose computed before the chain
    const k = smooth(0.3, 0.62, castFT), V0 = [hipY, leanX, twist, roll, chestX, chestY, headX, headY, thL, thR, knL, knR, thZL, thZR, shL, shR, shZL, shZR, elL, elR, shYL, shYR, wRX, wRY, wRZ];
    for (let i = 0; i < V0.length; i++) V0[i] = lerp(V0[i], B0[i], k);
    [hipY, leanX, twist, roll, chestX, chestY, headX, headY, thL, thR, knL, knR, thZL, thZR, shL, shR, shZL, shZR, elL, elR, shYL, shYR, wRX, wRY, wRZ] = V0; staffUp = 1 - k;
  }
  // banking into turns and leaning with acceleration (game-feel §2)
  roll += (h.bank || 0); leanX += (h.lean || 0);
  // M9: duck behind cover when an enemy shot is blocked near the hero (h._duckT from the 'block' event): snap down in
  // 50 ms, arm up over the face, head tucked, flinch away from the impact side, recover over 0.4 s
  const dkT = h._duckT === undefined ? 9 : G.time - h._duckT;
  if (dkT >= 0 && dkT < 0.6 && st !== 'roll' && st !== 'dead' && st !== 'hurt') {
    // round 2b: big enough for a ~30 px hero: deep crouch (hips −0.4 u), torso folded, head tucked under a raised
    // arm, flinch away from the impact; snaps in 40 ms, holds to 0.25 s, recovers by 0.6 s
    const a = dkT < 0.04 ? easeOut(dkT / 0.04) : 1 - easeInOut(sat((dkT - 0.25) / 0.35)), sd = h._duckS || 1;
    hipY -= 0.4 * a; knL += 1.5 * a; knR += 1.5 * a; thL -= 0.85 * a; thR -= 0.6 * a; thZL += 0.2 * a; thZR -= 0.2 * a;
    leanX += 0.55 * a; chestX += 0.35 * a; headX += 0.5 * a; twist += sd * 0.45 * a; roll += sd * 0.22 * a;
    if (st !== 'bow' && st !== 'cast') { shL = lerp(shL, -2.3, a); elL = lerp(elL, -2.1, a); shZL = lerp(shZL, -0.3, a); shYL = lerp(shYL, 0.5, a); shR = lerp(shR, -0.9, a); elR = lerp(elR, -1.6, a); }
  }
  // follow-through blend (M-b): leaving an action for idle/run eases out of the last action pose instead of snapping
  // (into actions there is no blend: action anime snaps). Rolls are never a source (their spin ends at a full turn).
  const V = [rootRX, rootRZ, rootY, pivot, pivotZ, hipY, leanX, twist, roll, chestX, chestY, headX, headY, thL, thR, knL, knR, thZL, thZR, shL, shR, shZL, shZR, elL, elR, shYL, shYR, wRX, wRY, wRZ, bowK, staffUp];
  if (!CAPTURE || CAPTURE === NOOP) {
    if (h._lst !== st) {
      const d = BLEND_FROM[h._lst];
      if (d && (st === 'idle' || st === 'run') && h._pv) { h._bf = h._pv.slice(); h._bd = d; h._bt = 0; } else h._bf = null;
      h._lst = st;
    }
    if (h._bf) {
      h._bt += dtp; const b = easeInOut(sat(h._bt / h._bd));
      if (b >= 1) h._bf = null; else for (let i = 0; i < V.length; i++) V[i] = lerp(h._bf[i], V[i], b);
    }
    h._pv = V.slice();
  }
  [rootRX, rootRZ, rootY, pivot, pivotZ, hipY, leanX, twist, roll, chestX, chestY, headX, headY, thL, thR, knL, knR, thZL, thZR, shL, shR, shZL, shZR, elL, elR, shYL, shYR, wRX, wRY, wRZ, bowK, staffUp] = V;

  // ---- chain
  const M0 = xf(M[0], null, h.x, h.y + rootY, h.z, 0, h._dy, 0);
  let base = M0;
  if (pivot) { xf(M[1], M0, 0, pivot, pivotZ, rootRX, 0, rootRZ); base = xf(M[2], M[1], 0, -pivot, -pivotZ, 0, 0, 0); }
  const Mp = xf(M[3], base, 0, hipY, 0, leanX, twist, roll); K.pelvis.put(Mp, fl);
  const Mt = xf(M[4], Mp, 0, 0.09, 0, chestX, chestY, 0); K.torso.put(Mt, fl);
  const Mh = xf(M[5], Mt, 0, 0.5, 0.01, headX, headY, 0); K.head.put(Mh, fl);
  RIGOUT.head.set(0, 0.2, 0).applyMatrix4(Mh); RIGOUT.chest.set(0, 0.3, 0.12).applyMatrix4(Mt);
  // arms (upper 0.3, fore 0.28); limb batch scaled per instance and tinted per part
  const MuL = xf(M[6], Mt, 0.25, 0.4, 0, shL, shYL, shZL), MuR = xf(M[7], Mt, -0.25, 0.4, 0, shR, shYR, shZR);
  K.limb.put(xf(M[8], MuL, 0, 0, 0, 0, 0, 0, 0.12, 0.3, 0.12), fl, TINT.sleeve); K.limb.put(xf(M[9], MuR, 0, 0, 0, 0, 0, 0, 0.12, 0.3, 0.12), fl, TINT.sleeve);
  const MfL = xf(M[10], MuL, 0, -0.3, 0, elL, 0, 0), MfR = xf(M[11], MuR, 0, -0.3, 0, elR, 0, 0);
  K.limb.put(xf(M[12], MfL, 0, 0, 0, 0, 0, 0, 0.11, 0.3, 0.11), fl, TINT.glove); K.limb.put(xf(M[13], MfR, 0, 0, 0, 0, 0, 0, 0.11, 0.3, 0.11), fl, TINT.glove);
  const MhR = xf(M[14], MfR, 0, -0.29, 0, 0, 0, 0), MhL = xf(M[15], MfL, 0, -0.29, 0, 0, 0, 0);
  RIGOUT.hand.set(0, 0, 0).applyMatrix4(MhR); RIGOUT.handL.set(0, 0, 0).applyMatrix4(MhL);
  // weapon
  const wpn = h.weapon || 'sword';
  if (wpn === 'sword') {
    const Mw = xf(M[16], MhR, 0, -0.02, 0.02, wRX, wRY, wRZ); K.sword.put(Mw, fl);
    RIGOUT.grip.set(0, 0.15, 0).applyMatrix4(Mw); RIGOUT.tip.set(0, 1.05, 0).applyMatrix4(Mw);
  } else if (wpn === 'bow') {
    const Mw = xf(M[16], MhL, 0, -0.02, 0, lerp(HPI * 0.25, HPI, bowK), 0, lerp(0.2, HPI * 0.1, bowK)); K.bow.put(Mw, fl);
    RIGOUT.grip.set(0, 0, 0).applyMatrix4(Mw); RIGOUT.tip.set(0, 0, 0.25).applyMatrix4(Mw);
  } else {
    // staff: in both hands when casting (held up in front), otherwise in the right hand like a walking staff
    const Mw = xf(M[16], MhR, 0.06 * staffUp, -0.02, lerp(0.02, 0.05, staffUp), lerp(-HPI + 0.25, -HPI * 0.98 + 0.1, staffUp), 0, 0.25 * staffUp); K.staff.put(Mw, fl);
    RIGOUT.grip.set(0, 0, 0).applyMatrix4(Mw); RIGOUT.tip.set(0, 1.13, 0).applyMatrix4(Mw);
  }
  // legs (thigh 0.4, shin+boot 0.42)
  for (const [s, th, kn, tz, mi] of [[1, thL, knL, thZL, 17], [-1, thR, knR, thZR, 20]]) {
    const Mth = xf(M[mi], Mp, s * 0.1, -0.05, 0, th, 0, tz);
    K.limb.put(xf(M[mi + 1], Mth, 0, 0, 0, 0, 0, 0, 0.14, 0.4, 0.15), fl, TINT.thigh);
    K.boot.put(xf(M[mi + 2], Mth, 0, -0.4, 0, kn, 0, 0), fl);
  }
  // cloak: two segments from the shoulders, blown back by speed (spring state from game.js)
  const ca = h.cloakA || 0.1, cb = h.cloakB || 0.15;
  const Mc1 = xf(M[23], Mt, 0, 0.46, -0.14, ca + 0.08, 0, 0, 0.42, 0.42, 1); K.cloak.put(Mc1, fl);
  const Mc2 = xf(M[24], Mt, 0, 0.46, -0.14, ca + 0.08, 0, 0), Mc2b = xf(M[25], Mc2, 0, -0.42, 0, cb - ca * 0.3, 0, 0, 0.46, 0.46, 1); K.cloak.put(Mc2b, fl);
  // scarf tails from the neck, lagging behind (two segments)
  const sa = h.scarfA || 0, sb = h.scarfB || 0;
  const Ms1 = xf(M[26], Mt, 0.06, 0.5, -0.13, -0.3 + sa * 0.5, 0.2 + sb * 0.3, 0, 1, 1, 0.38); K.scarf.put(Ms1, fl);
  const Ms0 = xf(M[27], Mt, 0.06, 0.5, -0.13, -0.3 + sa * 0.5, 0.2 + sb * 0.3, 0), Ms2 = xf(M[28], Ms0, 0, 0, -0.38, sa * 0.6, sb * 0.6, 0, 1, 1, 0.34); K.scarf.put(Ms2, fl);
  return M0;
}

/** Refresh RIGOUT (grip, tip, hands) from the current hero state without drawing: game steps run at 120 Hz and in
 * frame captures many steps run between renders, so effects sampled per step (the sword trail) must not read a
 * RIGOUT left over from the last render (it collapsed the trail into one point). */
const NOOP = () => {};
export function rigHero(h) { if (!h || CAPTURE) return; CAPTURE = NOOP; try { poseHero(h); } finally { CAPTURE = null; } }

// ============================================================================================ slime (example kind)
/** m: { x, y, z, yaw, hop (0..1 phase of the current hop), scale, flash, flinch, tint } */
export function poseSlime(K, m, M) {
  const s = m.scale || 1, h = m.hop || 0, fl = flashK(m.flash || 0);
  let sy = 1, y = 0;
  if (h < 0.22) sy = 1 - 0.32 * easeOut(h / 0.22);                                     // squash before the jump
  else if (h < 0.6) { const u = (h - 0.22) / 0.38; sy = 0.68 + 0.64 * Math.sin(Math.min(1, u * 1.6) * HPI) - 0.12 * u; y = Math.sin(u * PI) * 0.5; }
  else if (h < 0.76) { const u = (h - 0.6) / 0.16; sy = 1.2 - 0.5 * Math.sin(u * PI) - 0.2 * u; }  // land squash
  else sy = 1 + 0.04 * Math.sin((h - 0.76) / 0.24 * TAU);
  // M2b: hit squash to ~65 % height on the hit frame with a small stretch overshoot on the way back, recoil 0.5 u
  // along the blow (on top of the knock-back) and the hit-stop shake
  const fk = Math.sqrt(m.flinch || 0); sy *= 1 - 0.35 * fk   /* sqrt: the squash holds ~0.12 s before springing back (it read in no 10 fps frame) */ + 0.1 * Math.sin(sat((0.5 - fk) / 0.5) * PI) * (fk > 0 ? 1 : 0); const sx = 1 / Math.sqrt(Math.max(0.4, sy));
  const hs = hitShake(m), rx = (m.rcx || 0) * 0.5 * fk + hs, rz = (m.rcz || 0) * 0.5 * fk - hs * 0.5;             // hit recoil along the blow
  const M0 = xf(M[0], null, m.x + rx, m.y + y * s, m.z + rz, 0, m.yaw, 0, s * sx, s * sy, s * sx);
  K.body.put(M0, fl, m.tint || null); return M0;
}

// ============================================================================================ shatter / debris
const DEB = [];
const _dq = new THREE.Quaternion(), _dp = new THREE.Vector3(), _ds = new THREE.Vector3(), _dm = new THREE.Matrix4(), _dax = new THREE.Vector3();
const rr = (a, b) => a + (b - a) * Math.random();
export function addDebris(batch, mat, tint, vx, vy, vz, spin, life, o = {}) {
  if (DEB.length > 480) return null;
  const d = { batch, p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), vx, vy, vz, w: new THREE.Vector3(rr(-1, 1), rr(-1, 1), rr(-1, 1)).normalize(), ws: spin, life, max: life, tint: tint ? tint.slice() : null, rad: o.rad || batch.rad, rest: false, bounce: o.bounce === undefined ? 0.3 : o.bounce, flash: o.flash || 0 };
  mat.decompose(d.p, d.q, d.s); d.rad *= Math.max(d.s.x, d.s.y, 0.2); DEB.push(d); return d;
}
/** Break a unit apart: run its pose once with a capture hook; every part becomes a debris piece (pieces start exactly where the parts were). */
export function shatter(poseFn, e, impulse = [0, 2, 0], o = {}) {
  const [ix, iy, iz] = impulse, spread = o.spread === undefined ? 1.6 : o.spread;
  CAPTURE = (batch, mat, tint) => { addDebris(batch, mat, tint, ix + rr(-spread, spread), iy + rr(0.6, 2.4) * (o.up || 1), iz + rr(-spread, spread), rr(3, 11), rr(2.6, 4.2) * (o.life || 1), { flash: o.flash || 0.6 }); };
  try { poseFn(e); } finally { CAPTURE = null; }
}
export function updateDebris(dt, heightAt) {
  for (let i = DEB.length - 1; i >= 0; i--) {
    const d = DEB[i]; d.life -= dt;
    if (d.life <= 0) { swapRemove(DEB, i); continue; }
    d.flash = Math.max(0, d.flash - dt * 4);
    if (!d.rest) {
      d.vy -= 16 * dt; d.p.x += d.vx * dt; d.p.y += d.vy * dt; d.p.z += d.vz * dt;
      _dq.setFromAxisAngle(d.w, d.ws * dt); d.q.premultiply(_dq);
      const gy = heightAt(d.p.x, d.p.z) + d.rad * 0.5;
      if (d.p.y < gy) { d.p.y = gy; if (Math.abs(d.vy) < 1.4) { d.rest = true; d.vy = 0; } else d.vy = -d.vy * d.bounce; d.vx *= 0.5; d.vz *= 0.5; d.ws *= 0.5; }
    } else if (d.life < 0.8) d.p.y -= dt * 0.25;
    const sc = d.life < 0.5 ? Math.max(0.01, d.life / 0.5) : 1;             // fade by shrinking
    _dm.compose(d.p, d.q, _ds.copy(d.s).multiplyScalar(sc));
    d.batch.put(_dm, d.flash, d.tint);
  }
}
export const debrisCount = () => DEB.length;
export function clearDebris() { DEB.length = 0; }
