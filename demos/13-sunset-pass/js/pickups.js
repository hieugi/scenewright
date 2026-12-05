// Pickup visuals and ground marks (scenewright-gameplay feedback.md §7–8: a pickup must say what it is before the player walks
// to it; a hazard must paint where it will hit before it hits).
//   Pickups: one shape and colour per kind, about twice the old size, so they read at the pixel scale instead of as
//            white blobs: coin = gold disc on edge, skill = orb in the skill's colour on a gold ring (the HUD draws the
//            weapon icon on it), power = purple up-chevrons, potion = red flask. Slow bob; a tinted ring on the ground.
//            The HUD (hud.js) adds the short name when the hero is near.
//   Marks:   flat quads on the ground in one instanced draw, rebuilt every rendered frame (beginMarks in drawPickups,
//            which main.js calls before drawTraps), so they never stack up however often a frame is redrawn.
//            Shapes: disc (fill + rim), rect (fill + border, oriented), chevron (arrow along the lane). Used by
//            traps.js (fire lane, log sweep, boulder lane) and here for the golem's boulder landing circles.
//            Premultiplied alpha, depth-tested, no depth write, the alpha channel (character mask) untouched.
import * as THREE from 'three';
import { G, PI } from './state.js';
import { PartBatch, xf, MS } from './actors.js';
import { COL } from './look.js';
import { L, mulC } from './soup.js';
import { R, CAM } from './render.js';

// ============================================================================================ ground marks
const MAXM = 512;   // round 4: vent grates and log scuffs add marks
let MK = null;
const MARK_VERT = `
attribute vec4 iPos; attribute vec4 iAx; attribute vec4 iCol; attribute vec4 iMisc;
varying vec2 vP; varying vec4 vCol; varying vec4 vMisc; varying vec2 vHalf; varying vec2 vW;
void main(){
  vP = position.xy; vCol = iCol; vMisc = iMisc; vHalf = iAx.zw;
  vec2 u = iAx.xy, v = vec2(-u.y, u.x);
  vec2 q = u * position.x * iAx.z + v * position.y * iAx.w;
  vW = iPos.xz + q;
  gl_Position = projectionMatrix * viewMatrix * vec4(iPos.x + q.x, iPos.y, iPos.z + q.y, 1.0);
}`;
const MARK_FRAG = `
precision highp float; varying vec2 vP; varying vec4 vCol; varying vec4 vMisc; varying vec2 vHalf; varying vec2 vW;
uniform vec2 uRight; uniform float uCell;
// 4x4 Bayer threshold on a world-locked, screen-aligned grid of uCell world units (2 texels): the camera snaps by whole
// texels, so the pattern stays on the ground instead of crawling when the view scrolls
float bayer2(vec2 a){ a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
float bayer4(vec2 a){ return bayer2(0.5 * a) * 0.25 + bayer2(a); }
void main(){
  int type = int(vMisc.x + 0.5); float w = vMisc.y, fillA = vMisc.z, edgeA = vMisc.w, a = 0.0; vec3 col = vCol.rgb;
  if (type == 0) {                                   // disc: fill + rim (w = rim width in world units)
    float r = length(vP), rw = w / vHalf.x; if (r > 1.0) discard;
    a = r > 1.0 - rw ? edgeA : fillA;
  } else if (type == 1) {                            // rect: fill + border
    vec2 d = (1.0 - abs(vP)) * vHalf; float e = min(d.x, d.y);
    a = e < w ? edgeA : fillA;
  } else if (type == 3) {                            // dithered rect: border w at edgeA, inside a Bayer fill of density fillA
    vec2 d = (1.0 - abs(vP)) * vHalf; float e = min(d.x, d.y);
    vec2 sp = vec2(dot(vW, uRight), dot(vW, vec2(-uRight.y, uRight.x)) * 0.62) / uCell;
    a = e < w ? edgeA : (bayer4(sp) < fillA ? 0.85 : 0.0);
  } else if (type == 4) {                            // flame tongue pointing along +u: hot core, orange body
    float x = vP.x, y = abs(vP.y), body = 0.62 * (1.0 - x) * sqrt(max(0.0, (x + 1.0) * 0.5));
    if (y > body) discard;
    a = edgeA; if (y < body * 0.45 && x < 0.35) col = vec3(2.6, 1.9, 0.8);
  } else {                                           // chevron pointing along +u (type 5: with a dark outline)
    float x = vP.x, y = abs(vP.y), c = abs(x - (0.6 - y * 1.2));
    if (type == 5) { a = c < 0.36 && y < 0.9 ? edgeA : (c < 0.62 && y < 1.0 ? edgeA * 0.9 : 0.0); if (c >= 0.36 || y >= 0.9) col = vec3(0.04, 0.02, 0.02); }
    else a = c < 0.38 && y < 0.95 ? edgeA : 0.0;
  }
  a *= vCol.a; if (a < 0.004) discard;
  gl_FragColor = vec4(col * a, a);
}`;
function initMarks() {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 2, 1, 0, 3, 2]);
  const mk = () => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAXM * 4), 4); a.setUsage(THREE.DynamicDrawUsage); return a; };
  const attrs = { iPos: mk(), iAx: mk(), iCol: mk(), iMisc: mk() };
  for (const k in attrs) g.setAttribute(k, attrs[k]);
  g.instanceCount = 0;
  const mat = new THREE.ShaderMaterial({
    vertexShader: MARK_VERT, fragmentShader: MARK_FRAG, uniforms: { uRight: { value: new THREE.Vector2(1, 0) }, uCell: { value: 0.12 } }, transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.name = 'groundMarks';
  R.scene.add(mesh);
  MK = { mesh, g, attrs, n: 0, mat };
}
export function beginMarks() {
  if (!MK) return; MK.n = 0; MK.g.instanceCount = 0; MK.mesh.visible = false;
  const U = MK.mat.uniforms; if (CAM.right) U.uRight.value.set(CAM.right.x, CAM.right.z).normalize(); U.uCell.value = 2 * (R.px || 0.06);
}
function put(x, y, z, ux, uz, ha, hb, col, a, type, w, fillA, edgeA) {
  if (!MK || MK.n >= MAXM) return;
  const j = MK.n++, A = MK.attrs;
  A.iPos.array.set([x, y + 0.05, z, 0], j * 4); A.iAx.array.set([ux, uz, ha, hb], j * 4);
  A.iCol.array.set([col[0], col[1], col[2], a], j * 4); A.iMisc.array.set([type, w, fillA, edgeA], j * 4);
  MK.g.instanceCount = MK.n; MK.mesh.visible = true;
  for (const k in A) A[k].needsUpdate = true;
}
/** Disc of radius r: fill alpha fillA, rim of width w (world units) at alpha edgeA, all times a. */
export function markDisc(x, y, z, r, col, a = 1, { fill = 0.25, edge = 1, w = 0.12 } = {}) { put(x, y, z, 1, 0, r, r, col, a, 0, w, fill, edge); }
/** Rect centred at (x, z), long axis (ux, uz) unit, half sizes ha (along) × hb (across). */
export function markRect(x, y, z, ux, uz, ha, hb, col, a = 1, { fill = 0.25, edge = 1, w = 0.1 } = {}) { put(x, y, z, ux, uz, ha, hb, col, a, 1, w, fill, edge); }
/** Chevron arrow pointing along (ux, uz), half size sz; outline: true adds a dark rim (reads on any ground). */
export function markChevron(x, y, z, ux, uz, sz, col, a = 1, outline = false) { put(x, y, z, ux, uz, sz, sz, col, a, outline ? 5 : 2, 0, 0, 1); }
/** Rect with a border of width w (edge alpha) and a dithered inside: density 0..1 of 2-texel blocks lit (pixel falloff). */
export function markDither(x, y, z, ux, uz, ha, hb, col, a = 1, { density = 0.5, edge = 0, w = 0 } = {}) { put(x, y, z, ux, uz, ha, hb, col, a, 3, w, density, edge); }
/** Flat flame tongue pointing along (ux, uz): hot yellow core, body in col. */
export function markFlame(x, y, z, ux, uz, len, wid, col, a = 1) { put(x, y, z, ux, uz, len, wid, col, a, 4, 0, 0, 1); }

// ============================================================================================ pickups
let PB = null;
export const SKILL_TINT = { sword: [1.0, 0.92, 0.75], bow: [0.55, 1.0, 0.35], fire: [1.5, 0.45, 0.15], ice: [0.4, 0.85, 1.6], wind: [0.5, 1.3, 0.85] };
const RING = { coin: [1.5, 1.05, 0.3], power: [0.8, 0.35, 1.6], potion: [1.5, 0.25, 0.25] };
export function initPickups() {
  const purple = [0.42, 0.1, 0.9], purpleL = [0.72, 0.36, 1.25];
  PB = {
    // round coin turned to the camera (drawPickups): dark rim, bright raised face, stamped square hole, a white shine at
    // the upper left, so it reads as a coin at the pixel scale instead of a gold lump
    coin: new PartBatch((S) => {
      // plain (untextured) layer: the metal texel layer is pale steel and turned the gold cream (round 2b)
      S.cyl(0.34, 0.07, 0, 0, 0, [0.42, 0.22, 0.03], { n: 12, rough: 0.5, r: [PI / 2, 0, 0], emis: 0.02 });
      S.cyl(0.27, 0.1, 0, 0, 0, [1.0, 0.55, 0.07], { n: 12, rough: 0.45, r: [PI / 2, 0, 0], emis: 0.1 });
      S.box(0.1, 0.1, 0.11, 0, 0, 0, mulC(COL.gold, 0.45), { jit: 0, emis: 0.02 });
      S.box(0.07, 0.07, 0.04, -0.13, 0.13, 0.055, [2.2, 2.1, 1.8], { jit: 0, emis: 0.6 });
    }, 80, { shadow: true, rad: 0.24, name: 'coin' }),
    // orb in the skill's colour (tinted per instance) and an untinted gold cradle
    skillOrb: new PartBatch((S) => {
      S.ico(0.42, 0, 0, 0, [0.85, 0.85, 0.85], { d: 1, emis: 0.18, jit: 0, rough: 0.3 });
      S.ico(0.2, -0.14, 0.16, 0.2, [1.25, 1.25, 1.25], { d: 0, emis: 0.3, jit: 0 });            // highlight
    }, 12, { rad: 0.42, name: 'skillOrb' }),
    skillBase: new PartBatch((S) => {
      S.cyl(0.5, 0.06, 0, 0, 0, COL.gold, { n: 10, l: L.metal, rough: 0.35, emis: 0.05 });
      for (let k = 0; k < 4; k++) { const a = k / 4 * PI * 2 + PI / 4; S.box(0.08, 0.22, 0.08, Math.cos(a) * 0.42, 0.11, Math.sin(a) * 0.42, COL.gold, { l: L.metal, jit: 0 }); }
    }, 12, { rad: 0.5, name: 'skillBase' }),
    // two purple up-chevrons stacked (built in the local x–y plane; faced to the camera when drawn)
    power: new PartBatch((S) => {
      for (const [y, c] of [[0.0, purple], [0.36, purpleL]]) for (const s of [-1, 1]) S.box(0.5, 0.17, 0.17, s * 0.18, y + 0.12, 0, c, { jit: 0, emis: 0.12, r: [0, 0, s * PI / 4] });
    }, 12, { rad: 0.45, name: 'powerDrop' }),
    // red flask: round body, glass neck, cork, a white glint
    potion: new PartBatch((S) => {
      S.sph(0.3, 0, 0, 0, [1.25, 0.12, 0.14], { w: 10, h: 8, emis: 0.14, rough: 0.2 });
      S.box(0.08, 0.12, 0.05, -0.12, 0.1, 0.27, [1.6, 1.5, 1.5], { jit: 0, emis: 0.3 });
      S.cyl(0.11, 0.2, 0, 0.36, 0, [0.85, 0.95, 1.0], { n: 6, rough: 0.2 });
      S.cyl(0.13, 0.1, 0, 0.5, 0, COL.woodL, { n: 6, l: L.wood });
    }, 12, { rad: 0.3, name: 'potion' }),
  };
  initMarks();
  return PB;
}
/** World-space centre of a pickup's body (the HUD anchors the skill icon and names on it). */
export function pickupCentre(p, out = {}) {
  const bob = p.landed ? Math.sin(p.t * 2.4 + p.seed) * 0.08 : 0, lift = p.kind === 'coin' ? 0.05 : 0.25;
  out.x = p.x; out.y = p.y + lift + bob; out.z = p.z; return out;
}
const _c = {};
export function drawPickups() {
  beginMarks();
  if (!PB) return;
  const fy = Math.atan2(-CAM.right.z, CAM.right.x);       // yaw that turns local x onto the screen's right
  for (const p of G.pickups) {
    const fadeIn = Math.min(1, p.t * 6); pickupCentre(p, _c);
    const gy = G.world.heightAt(p.x, p.z);
    if (p.kind === 'coin') {
      PB.coin.put(xf(MS[32], null, _c.x, _c.y + 0.06, _c.z, 0, fy + 0.55 * Math.sin(p.t * 2.2 + p.seed), 0, fadeIn, fadeIn, fadeIn), 0, null);
      if (p.landed) markDisc(p.x, gy, p.z, 0.34, [1.1, 0.6, 0.1], 0.45, { fill: 0.1, edge: 0.8, w: 0.07 });
    } else if (p.kind === 'skill') {
      const tint = SKILL_TINT[p.skill] || [1, 1, 1];
      // orbs wait 25 s (round 2, taken with F): blink faster and faster over the last 5 s
      const left = orbLeft(p), blinkOff = p.hide !== undefined ? !!p.hide : left < 5 && Math.floor(p.t * (left < 2 ? 10 : 5)) % 2 === 1;
      if (!blinkOff) PB.skillOrb.put(xf(MS[32], null, _c.x, _c.y, _c.z, 0, fy, 0, fadeIn, fadeIn, fadeIn), 0.08 + 0.06 * Math.sin(p.t * 5), tint);
      PB.skillBase.put(xf(MS[33], null, p.x, gy + 0.02, p.z, 0, p.t * 0.8, 0, fadeIn, 1, fadeIn), 0, null);
      const pulse = 0.75 + 0.25 * Math.sin(p.t * 4), sel = isPrompted(p);
      markDisc(p.x, gy, p.z, 0.8, tint.map((v) => v * 0.9), pulse * (blinkOff ? 0.4 : 1), { fill: 0.22, edge: 0.9, w: 0.1 });
      if (sel) markDisc(p.x, gy, p.z, 1.05 + 0.05 * Math.sin(G.realTime * 8), [1.9, 1.5, 0.6], 1, { fill: 0, edge: 1, w: 0.09 });   // the orb F would take
    } else if (p.kind === 'power') {
      PB.power.put(xf(MS[32], null, _c.x, _c.y - 0.15, _c.z, 0, fy + 0.35 * Math.sin(p.t * 1.6), 0, fadeIn, fadeIn, fadeIn), 0, null);
      markDisc(p.x, gy, p.z, 0.62, RING.power, 0.8 + 0.2 * Math.sin(p.t * 4), { fill: 0.22, edge: 0.9, w: 0.1 });
    } else if (p.kind === 'potion') {
      PB.potion.put(xf(MS[32], null, _c.x, _c.y - 0.1, _c.z, 0.15 * Math.sin(p.t * 2), fy, 0.12 * Math.sin(p.t * 1.7), fadeIn, fadeIn, fadeIn), 0, null);
      markDisc(p.x, gy, p.z, 0.55, RING.potion, 0.8, { fill: 0.2, edge: 0.9, w: 0.1 });
    }
  }
  drawBossMarks();
  drawFacing();
}
/** Seconds an orb has left (S: p.ttl / p.life when set, else the round-2 default of 25 s). */
export function orbLeft(p) { if (Number.isFinite(p.left)) return p.left; const ttl = p.ttl !== undefined ? p.ttl : p.life !== undefined ? p.life : 25; return ttl - p.t; }
const slotId = (v) => (v && typeof v === 'object' ? v.id : v);
/** The skill orb F would take now: G.pickPrompt from game.js (S) when it publishes one, else the same rule computed here
 * (nearest landed skill orb within 1.6 u), so the HUD prompt works either way. */
export function currentPrompt() {
  if (G.pickPrompt !== undefined) return G.pickPrompt;
  const h = G.hero; if (!h || h.dead || G.phase !== 'play') return null;
  let best = null, bd = 1.6;
  for (const p of G.pickups) { if (p.kind !== 'skill' || !p.landed) continue; const d = Math.hypot(p.x - h.x, p.z - h.z); if (d < bd) { bd = d; best = p; } }
  if (!best) return null;
  const ids = (G.slots || []).map(slotId), full = ids.length >= 3;
  return { id: best.skill, slot: full ? 2 : ids.length, replacesId: full ? ids[0] : null, x: best.x, z: best.z, p: best, dup: ids.includes(best.skill) };
}
function isPrompted(p) { const q = currentPrompt(); return !!(q && (q.p === p || (Math.abs(q.x - p.x) < 0.05 && Math.abs(q.z - p.z) < 0.05))); }
// Facing chevron (round 2, keys 1–3 fire toward the facing): a small outlined arrow on the ground in front of the hero.
function drawFacing() {
  const h = G.hero; if (!h || h.dead || G.phase === 'title' || G.phase === 'win') return;
  let fx = h.facing && Number.isFinite(h.facing.x) ? h.facing.x : Math.sin(h.yaw || 0), fz = h.facing && Number.isFinite(h.facing.z) ? h.facing.z : Math.cos(h.yaw || 0);
  const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
  // round 2b: always on. Facing up-screen the body hides the ground up to ~2.2 u behind the feet (pitch 38°), so the
  // chevron moves out past it; gold with a dark rim, lifted a little so raised cobbles never cover it
  const away = Math.max(0, -(fx + fz) * Math.SQRT1_2), d = 1.0 + 1.5 * away;            // screen-up = world (-1, -1)/√2 at yaw 45°
  const x = h.x + fx * d, z = h.z + fz * d, a = h.state === 'roll' ? 0.5 : 1;
  if (G.level === 2) {
    // round 2 (L2): the hero's own mark is a small white ring under the feet with a short white tick on its rim toward
    // the facing: no gold chevron, so it never reads as the boulder lane's warning chevrons
    const gy = G.world.heightAt(h.x, h.z) + 0.1, rr = 0.62, ex = h.x + fx * (rr + 0.12), ez = h.z + fz * (rr + 0.12);
    markDisc(h.x, gy, h.z, rr, [1.5, 1.5, 1.5], 0.55 * a, { fill: 0, edge: 1, w: 0.07 });
    markChevron(ex, G.world.heightAt(ex, ez) + 0.1, ez, fx, fz, 0.2, [1.8, 1.8, 1.8], 0.8 * a, false);
    return;
  }
  markChevron(x, G.world.heightAt(x, z) + 0.12, z, fx, fz, 0.42, [2.1, 1.25, 0.22], a, true);
}

// ============================================================================================ golem boulder landing circles
// Wind-up: a circle where the boulder will land (m.throwTarget when the golem exposes it, else the hero's spot, which is
// what the throw aims at), brightening over the 0.9 s wind-up. In flight: the exact landing point of each boulder from
// its ballistic path, the circle closing in as it falls.
const BOULDER_R = 1.4, WARN = [1.7, 0.35, 0.18], POD_R = 1.6, POD_RIM = [1.2, 1.7, 0.35];
function landing(p, out) {
  const W = G.world, g = p.gravity || 18; let gy = W.heightAt(p.x, p.z), t = 0;
  for (let k = 0; k < 3; k++) {
    const a = 0.5 * g, b = -p.vy, c = gy + 0.3 - p.y, disc = b * b - 4 * a * c;
    t = disc > 0 ? (-b + Math.sqrt(disc)) / (2 * a) : 0;
    gy = W.heightAt(p.x + p.vx * t, p.z + p.vz * t);
  }
  out.x = p.x + p.vx * t; out.z = p.z + p.vz * t; out.y = gy; out.t = t; return out;
}
const _l = {};
function drawBossMarks() {
  const h = G.hero; if (!h) return;
  for (const m of G.monsters) {
    if (!m.boss || m.dead || m.st !== 'throwWind') continue;
    const tg = m.throwTarget || h, k = Math.min(1, (m.stT || 0) / 0.9), y = G.world.heightAt(tg.x, tg.z);
    if (m.warden) { markDisc(tg.x, y, tg.z, POD_R * (1.5 - 0.5 * k), POD_RIM, 0.35 + 0.6 * k, { fill: 0, edge: 1, w: 0.09 }); continue; }
    markDisc(tg.x, y, tg.z, BOULDER_R * (1.5 - 0.5 * k), WARN, 0.35 + 0.65 * k, { fill: 0.12 + 0.18 * k, edge: 1, w: 0.12 });
  }
  for (const p of G.projectiles) {
    if (p.kind !== 'golemBoulder' || p.dead || p.grounded) continue;
    landing(p, _l); const k = Math.max(0, Math.min(1, 1 - _l.t / 1.0));
    if (p.pod) {
      // thorn pod (round 2, L2): where it lands, a dark-green patch outline with a yellow-green rim closing in, not the
      // boulder's salmon disc (the bramble it grows is drawn in monsters.js)
      markDisc(_l.x, _l.y, _l.z, POD_R, [0.05, 0.16, 0.04], 0.7, { fill: 0.45, edge: 0, w: 0 });
      markDisc(_l.x, _l.y, _l.z, POD_R, POD_RIM, 0.6 + 0.4 * k, { fill: 0, edge: 1, w: 0.1 });
      markDisc(_l.x, _l.y, _l.z, POD_R * Math.max(0.15, k), [1.9, 2.2, 0.5], 0.9, { fill: 0, edge: 1, w: 0.08 });
      continue;
    }
    markDisc(_l.x, _l.y, _l.z, BOULDER_R, WARN, 0.7 + 0.3 * k, { fill: 0.18 + 0.25 * k, edge: 1, w: 0.14 });
    markDisc(_l.x, _l.y, _l.z, BOULDER_R * Math.max(0.15, k), [2.2, 0.8, 0.3], 0.9, { fill: 0, edge: 1, w: 0.1 });
  }
}
