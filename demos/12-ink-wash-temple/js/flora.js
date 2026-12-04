// Plants the viewer can reach, built in 3D (near rule): bamboo, pines, peach trees, grass and reeds. Stems are tapered
// tubes in the ink material; leaves, needle pads and blades are quads placed in space, each carrying one painted stroke
// from an atlas; blossoms are round red dots. Every vertex carries its object slot (reveal), its sway in metres at
// full breeze and a phase, so the wind moves leaves with the culm that holds them.
import * as THREE from 'three';
import { rng } from './brush.js';

const UP = new THREE.Vector3(0, 1, 0);

export function constAttr(geo, name, v) {
  const n = geo.attributes.position.count;
  geo.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(n).fill(v), 1));
  return geo;
}

/** A tube along a curve whose radius follows rFn(t) and whose sway follows swayFn(t); outward faces. */
export function taperTube(curve, segs, radial, rFn, swayFn = () => 0, bump = null) {
  const fr = curve.computeFrenetFrames(segs, false);
  const pos = [], nor = [], sw = [], ind = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, P = curve.getPointAt(t), N = fr.normals[i], B = fr.binormals[i], r = rFn(t), s = swayFn(t);
    for (let j = 0; j <= radial; j++) {
      const v = (j / radial) * Math.PI * 2, sin = Math.sin(v), cos = -Math.cos(v);
      const nx = cos * N.x + sin * B.x, ny = cos * N.y + sin * B.y, nz = cos * N.z + sin * B.z;
      nor.push(nx, ny, nz);
      const rr = bump ? r * bump(t, v) : r;
      pos.push(P.x + rr * nx, P.y + rr * ny, P.z + rr * nz);
      sw.push(s);
    }
  }
  for (let i = 1; i <= segs; i++) for (let j = 1; j <= radial; j++) {
    const a = (radial + 1) * (i - 1) + (j - 1), b = (radial + 1) * i + (j - 1), c = (radial + 1) * i + j, d = (radial + 1) * (i - 1) + j;
    ind.push(a, b, d, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aSway', new THREE.Float32BufferAttribute(sw, 1));
  g.setIndex(ind);
  return g;
}

/** Quads that carry painted strokes (leaves, pads, blades). */
export class QuadBuf {
  constructor() { this.pos = []; this.uv = []; this.tone = []; this.obj = []; this.sway = []; this.phase = []; this.idx = []; }
  /** rows: [[point, v, sway]], side: unit vector across, half width w, u range of the atlas cell. */
  strip(rows, side, w, u0, u1, tone, obj, phase, v0 = 0.02, v1 = 0.98) {
    const b = this.pos.length / 3;
    for (const [p, v, s] of rows) {
      this.pos.push(p.x - side.x * w, p.y - side.y * w, p.z - side.z * w, p.x + side.x * w, p.y + side.y * w, p.z + side.z * w);
      const vv = v0 + (v1 - v0) * v;
      this.uv.push(u0, vv, u1, vv);
      this.tone.push(tone, tone); this.obj.push(obj, obj); this.sway.push(s, s); this.phase.push(phase, phase);
    }
    for (let i = 0; i < rows.length - 1; i++) { const a = b + i * 2; this.idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aTone', new THREE.Float32BufferAttribute(this.tone, 1));
    g.setAttribute('aObj', new THREE.Float32BufferAttribute(this.obj, 1));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(this.sway, 1));
    g.setAttribute('aPhase', new THREE.Float32BufferAttribute(this.phase, 1));
    g.setIndex(this.idx);
    return g;
  }
}

/** Round dots: blossoms and buds. */
export class DotBuf {
  constructor() { this.pos = []; this.size = []; this.red = []; this.dark = []; this.obj = []; this.sway = []; this.phase = []; this.alpha = []; this.kind = []; }
  /** kind: 0 wet dab, 1 open flower face-on, 2 speck, 3 wash blot, 4 single petal, 5 bud, 6 half open, 7 open from the side, 8 open from behind */
  add(p, size, red, dark, obj, sway, phase, alpha = 1, kind = 0) { this.pos.push(p.x, p.y, p.z); this.size.push(size); this.red.push(red); this.dark.push(dark); this.obj.push(obj); this.sway.push(sway); this.phase.push(phase); this.alpha.push(alpha); this.kind.push(kind); }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    for (const [k, a] of [['aSize', this.size], ['aRed', this.red], ['aDark', this.dark], ['aObj', this.obj], ['aSway', this.sway], ['aPhase', this.phase], ['aAlpha', this.alpha], ['aKind', this.kind]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 1));
    return g;
  }
}

/** Space taken by trunks and limbs (round 18, P4): a grid of spheres, shared by a whole grove, so a new limb can test
 *  whether it would pass through a trunk or another limb, its own tree's or a neighbour's, before it is drawn. */
export class Occupancy {
  constructor(cell = 1.0) { this.cell = cell; this.map = new Map(); this.stats = { tested: 0, rerouted: 0, dropped: 0, kept: 0 }; }
  key(x, y, z) { return `${Math.floor(x / this.cell)},${Math.floor(y / this.cell)},${Math.floor(z / this.cell)}`; }
  addCurve(c, rFn, n = 14) {
    for (let k = 0; k <= n; k++) {
      const t = k / n, p = c.getPointAt(t), k2 = this.key(p.x, p.y, p.z);
      if (!this.map.has(k2)) this.map.set(k2, []);
      this.map.get(k2).push([p.x, p.y, p.z, rFn(t)]);
    }
  }
  /** true if the curve (radius rFn) passes through anything already there; points near `from` are ignored. */
  hits(c, rFn, from, n = 12) {
    for (let k = 1; k <= n; k++) {
      const t = k / n, p = c.getPointAt(t), rr = rFn(t);
      if (p.distanceTo(from) < 0.35 + rr * 3) continue;
      const cx = Math.floor(p.x / this.cell), cy = Math.floor(p.y / this.cell), cz = Math.floor(p.z / this.cell);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let l = -1; l <= 1; l++) {
        const list = this.map.get(`${cx + i},${cy + j},${cz + l}`);
        if (!list) continue;
        for (const [x, y, z, r2] of list) {
          const dx = p.x - x, dy = p.y - y, dz = p.z - z;
          if (dx * dx + dy * dy + dz * dz < ((rr + r2) * 1.25 + 0.04) ** 2) return true;
        }
      }
    }
    return false;
  }
}

/** Flowers and petals: quads from the flower atlas (see ink.js flowerMaterial). */
export class FlowerBuf {
  constructor() { this.c = []; this.corner = []; this.dir = []; this.size = []; this.rot = []; this.cell = []; this.red = []; this.flat = []; this.obj = []; this.sway = []; this.phase = []; this.idx = []; }
  add(p, size, rot, dir, cell, red, obj, sway, phase, flat = 0) {
    const b = this.c.length / 3;
    for (const [cx, cy] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
      this.c.push(p.x, p.y, p.z); this.corner.push(cx, cy); this.dir.push(dir.x, dir.y, dir.z);
      this.size.push(size); this.rot.push(rot); this.cell.push(cell); this.red.push(red); this.flat.push(flat);
      this.obj.push(obj); this.sway.push(sway); this.phase.push(phase);
    }
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aCorner', new THREE.Float32BufferAttribute(this.corner, 2));
    g.setAttribute('aDir', new THREE.Float32BufferAttribute(this.dir, 3));
    for (const [k, a] of [['aSize', this.size], ['aRot', this.rot], ['aCell', this.cell], ['aRed', this.red], ['aFlat', this.flat], ['aObj', this.obj], ['aSway', this.sway], ['aPhase', this.phase]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 1));
    g.setIndex(this.idx);
    return g;
  }
}

/** Brush strokes along 3D curves (branches, trunks, roots): two vertices per sample, widened in the shader. */
export class StrokeBuf {
  constructor() { this.pos = []; this.tan = []; this.side = []; this.width = []; this.uv = []; this.tone = []; this.obj = []; this.sway = []; this.phase = []; this.idx = []; }
  /** col 0 = bark, 1 = branch; vScale = metres of stroke per texture repeat (scaled by width). */
  curve(c, segs, rFn, swayFn, tone, col, obj, phase, voff = null) {
    const b = this.pos.length / 3, L = c.getLength();
    let v = voff ?? ((phase * 7.31 + b * 0.013) % 1), prevW = rFn(0) * 2;   // each stroke starts at its own place in the texture
    for (let i = 0; i <= segs; i++) {
      const t = i / segs, P = c.getPointAt(t), T = c.getTangentAt(t), w = rFn(t) * 2, s = swayFn(t);
      if (i > 0) v += (L / segs) / Math.max(0.08, (w + prevW) * 0.5 * 9.0);   // long dry streaks, not a striped tile
      prevW = w;
      for (const sd of [-1, 1]) {
        this.pos.push(P.x, P.y, P.z); this.tan.push(T.x, T.y, T.z); this.side.push(sd); this.width.push(w);
        this.uv.push(col * 0.5 + (sd < 0 ? 0.004 : 0.496), v); this.tone.push(tone); this.obj.push(obj); this.sway.push(s); this.phase.push(phase);
      }
    }
    for (let i = 0; i < segs; i++) { const a = b + i * 2; this.idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aTangent', new THREE.Float32BufferAttribute(this.tan, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    for (const [k, a] of [['aSide', this.side], ['aWidth', this.width], ['aTone', this.tone], ['aObj', this.obj], ['aSway', this.sway], ['aPhase', this.phase]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 1));
    g.setIndex(this.idx);
    return g;
  }
}

function sideOf(dir, r, twist = 1.4) {
  const side = new THREE.Vector3().crossVectors(dir, UP);
  if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
  return side.normalize().applyAxisAngle(dir, (r() - 0.5) * twist);
}

// ---------- bamboo ----------
export function bambooClump(x, z, yAt, n, seed, add, Q, obj) {
  const r = rng(seed);
  const leaf = (P, dir, len, tone, sway, ph) => {
    const side = sideOf(dir, r);
    const w = len * (128 / 470) * 0.5, cell = Math.floor(r() * 4);
    const mid = P.clone().addScaledVector(dir, len * 0.5);
    const d2 = dir.clone().addScaledVector(UP, -0.35 - r() * 0.4).normalize();
    const tip = mid.clone().addScaledVector(d2, len * 0.5);
    Q.strip([[P, 0, sway], [mid, 0.5, sway * 1.05], [tip, 1, sway * 1.1]], side, w, cell / 4, (cell + 1) / 4, tone, obj, ph);
  };
  const cluster = (P, hor, tone, sway, ph) => {
    const k = 4 + Math.floor(r() * 5);
    for (let i = 0; i < k; i++) {
      const yaw = (r() - 0.5) * 1.4, up = r() < 0.2 ? 0.2 + r() * 0.4 : -(0.25 + r() * 0.9);
      const d = hor.clone().applyAxisAngle(UP, yaw);
      d.y = 0;
      d.normalize().multiplyScalar(Math.cos(up)).add(new THREE.Vector3(0, Math.sin(up), 0)).normalize();
      leaf(P, d, 0.3 + r() * 0.18, tone * (0.75 + 0.35 * r()), sway, ph + r());
    }
  };
  for (let c = 0; c < n; c++) {
    const a0 = r() * Math.PI * 2, rr = Math.sqrt(r()) * 0.55;
    const bx = x + Math.cos(a0) * rr, bz = z + Math.sin(a0) * rr, yb = yAt(bx, bz) - 0.05;
    const H = 6.2 + r() * 2.8, lean = 0.02 + r() * 0.05, bend = 0.5 + r() * 0.8, S = (r() - 0.5) * 0.2;
    const ld = Math.atan2(bz - z, bx - x) + (r() - 0.5) * 0.8;
    const dir = new THREE.Vector3(Math.cos(ld), 0, Math.sin(ld)), perp = new THREE.Vector3(-dir.z, 0, dir.x);
    const at = (h) => new THREE.Vector3(bx, yb + h, bz).addScaledVector(dir, lean * h + bend * (h / H) ** 2).addScaledVector(perp, S * Math.sin((h / H) * Math.PI * 2));
    const pts = [];
    for (let k = 0; k <= 12; k++) pts.push(at((H * k) / 12));
    const curve = new THREE.CatmullRomCurve3(pts);
    const r0 = 0.045 + r() * 0.015, amp = 0.7 + r() * 0.3, ph = r() * 6.28;
    const swayAt = (t) => amp * t * t;                                   // a culm bends from its foot
    add('bamboo', taperTube(curve, 48, 7, (t) => r0 * (1 - 0.55 * t), swayAt), obj, ph);
    const tone = 0.8 + r() * 0.18;
    let h = 0.25 + r() * 0.1, sp = 0.3 + r() * 0.06, alt = r() < 0.5 ? 1 : -1;
    const q = new THREE.Quaternion();
    while (h < H - 0.2) {
      const t = Math.min(1, h / H), P = curve.getPointAt(t), T = curve.getTangentAt(t);
      const ring = new THREE.CylinderGeometry(1, 1, 1, 9, 1, false);
      ring.scale(r0 * (1 - 0.55 * t) * (1.08 + r() * 0.12), 0.012 + r() * 0.02, r0 * (1 - 0.55 * t) * (1.08 + r() * 0.12));
      ring.rotateX((r() - 0.5) * 0.25).rotateZ((r() - 0.5) * 0.25);   // node marks tilt a little, like hand ticks
      q.setFromUnitVectors(UP, T);
      ring.applyQuaternion(q).translate(P.x, P.y, P.z);
      add('node', constAttr(ring, 'aSway', swayAt(t)), obj, ph);
      if (t > 0.3 && r() < 0.92) {
        alt = -alt;
        const ya = ld + alt * (1.2 + r() * 0.9);
        const hor = new THREE.Vector3(Math.cos(ya), 0, Math.sin(ya));
        const el = 0.6 + r() * 0.35, L = (0.45 + r() * 0.6) * (1 - 0.3 * t);
        const bd = hor.clone().multiplyScalar(Math.cos(el)).add(new THREE.Vector3(0, Math.sin(el), 0));
        const p1 = P.clone().addScaledVector(bd, L * 0.5), p2 = P.clone().addScaledVector(bd, L).add(new THREE.Vector3(0, -0.12 * L, 0));
        const s0 = swayAt(t);
        add('twig', taperTube(new THREE.CatmullRomCurve3([P, p1, p2]), 8, 5, (u) => 0.011 * (1 - 0.6 * u), (u) => s0 * (1 + 0.15 * u)), obj, ph);
        cluster(p2, hor, tone, s0 * 1.15, ph);
        cluster(p1, hor, tone * 0.9, s0 * 1.08, ph);
        if (r() < 0.5) cluster(P.clone().addScaledVector(bd, L * 0.25), hor, tone * 0.85, s0, ph);
      }
      h += sp * (0.85 + r() * 0.3);
      sp *= 1.04;
    }
    const top = curve.getPointAt(1);
    cluster(top, dir, tone, amp, ph);
    cluster(top, dir.clone().negate(), tone, amp, ph);
  }
}

// ---------- pine ----------
/** Gnarled width: ridges, bulges and knots along a trunk, never an even taper. */
const gnarlW = (seed, k = 1) => (t) => 1 + k * (0.1 * Math.sin(t * 6 + seed) + 0.03 * Math.sin(t * 13 + seed * 3) + 0.12 * Math.max(0, Math.sin(t * 5 + seed * 5)) ** 6);   // broad swells, no ripples

/**
 * A pine as ink painters draw it. Trunk and limbs are brush strokes along a 3D skeleton (they face the eye, so they read
 * as strokes from any side): a leaning, crooked, gnarled trunk with scale marks and dark knots; sparse limbs that droop
 * and turn up; crooked twigs ending in small clusters of needle wheels.
 */
export function pine(x, z, y0, seed, S, P, D, obj, leanAz, size = 1) {
  const r = rng(seed);
  const H = (6.5 + r() * 2.5) * size, lean = 0.18 + r() * 0.16;
  const ld = leanAz ?? r() * Math.PI * 2;
  const dir = new THREE.Vector3(Math.cos(ld), 0, Math.sin(ld)), perp = new THREE.Vector3(-dir.z, 0, dir.x);
  const kink = r() * 6;
  const at = (h) => new THREE.Vector3(x, y0 + h, z).addScaledVector(dir, lean * h + 0.9 * size * Math.sin((h / H) * 2.6 + kink) * (h / H))
    .addScaledVector(perp, 0.6 * size * Math.sin((h / H) * 4.1 + kink));
  const pts = [];
  for (let k = 0; k <= 14; k++) pts.push(at((H * k) / 14).add(new THREE.Vector3((r() - 0.5) * 0.12, 0, (r() - 0.5) * 0.12).multiplyScalar(size)));
  const curve = new THREE.CatmullRomCurve3(pts);
  const ph = r() * 6.28, amp = 0.45, r0 = 0.34 * size, gw = gnarlW(seed, 0.8);
  const rT = (t) => r0 * (1 - 0.7 * t) * (t < 0.06 ? 1 + (0.06 - t) * 9 : 1) * gw(t);
  S.curve(curve, 48, rT, (t) => amp * t * t, 0.85 + r() * 0.25, 0, obj, ph);
  // a second, thinner stroke beside the trunk: painters build a trunk from two or three strokes
  S.curve(curve, 48, (t) => rT(t) * 0.45, (t) => amp * t * t, 0.75, 1, obj, ph + 1);
  for (let k = 0; k < 9; k++) { // dark knots and moss dots on the bark
    const t = 0.05 + r() * 0.8, Pk = curve.getPointAt(t);
    D.add(Pk.clone().add(new THREE.Vector3(r() - 0.5, 0, r() - 0.5).multiplyScalar(rT(t) * 1.4)), (0.07 + r() * 0.08) * size, 0, 0.92, obj, amp * t * t, r() * 6);
  }
  const tier = (C, rx, sway, tone) => {
    const n = Math.round(8 + rx * 16 / size);
    for (let i = 0; i < n; i++) {
      const u = r() * 2 - 1, v = r() * 2 - 1;
      if (u * u + v * v > 1) continue;
      const c = C.clone().add(new THREE.Vector3(u * rx, (r() - 0.35) * 0.14 * size, v * rx * 0.75));   // a flat tier, not a ball
      const sz = (0.5 + r() * 0.7) * size;
      const flat = r() < 0.3;
      const nrm = flat ? new THREE.Vector3((r() - 0.5) * 0.4, 1, (r() - 0.5) * 0.4).normalize()
        : new THREE.Vector3(Math.cos(r() * 6.28), (r() - 0.3) * 0.5, Math.sin(r() * 6.28)).normalize();
      const a = new THREE.Vector3().crossVectors(nrm, flat ? new THREE.Vector3(1, 0, 0) : UP).normalize();
      const b = new THREE.Vector3().crossVectors(nrm, a).normalize();
      if (!flat && b.y < 0) b.negate();
      const cell = Math.floor(r() * 4), u0 = (cell % 2) / 2, v1 = 1 - Math.floor(cell / 2) / 2;
      P.strip([[c.clone().addScaledVector(b, -sz * 0.5), 0, sway], [c.clone().addScaledVector(b, sz * 0.5), 1, sway]], a, sz * 0.5,
        u0 + 0.01, u0 + 0.49, tone * (0.35 + 0.75 * (1 - Math.hypot(u, v) * 0.7) * (0.7 + 0.3 * r())), obj, ph + r(), v1 - 0.49, v1 - 0.01);   // dark core, pale ragged rim
    }
    D.add(C.clone().add(new THREE.Vector3(0, -0.12 * size, 0)), rx * 1.7, 0, 0.28, obj, sway, ph, 0.35);   // a grey wash under the tier
  };
  const nL = 5 + Math.floor(r() * 3);
  for (let i = 0; i < nL; i++) {
    const t = 0.38 + (i / nL) * 0.55, B = curve.getPointAt(t);
    const az = ld + (i % 2 ? 1 : -1) * (0.9 + r() * 1.4) + (r() < 0.3 ? Math.PI : 0);
    const hor = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
    const L = (2.0 + r() * 1.6) * (1.15 - t * 0.7) * size;
    const m = B.clone().addScaledVector(hor, L * 0.55).add(new THREE.Vector3((r() - 0.5) * 0.3, -0.3, (r() - 0.5) * 0.3).multiplyScalar(size));
    const e = B.clone().addScaledVector(hor, L).add(new THREE.Vector3(0, (0.15 + r() * 0.3) * size, 0));
    const s0 = amp * t * t, lc = new THREE.CatmullRomCurve3([B, m, e]);
    S.curve(lc, 14, (u) => rT(t) * 0.42 * (1 - 0.7 * u) * gw(u + i), (u) => s0 * (1 + u), 0.9, 1, obj, ph);
    const nt = 2 + Math.floor(r() * 2);
    for (let k = 0; k < nt; k++) {
      const st = 0.5 + r() * 0.5, Sp = lc.getPointAt(st);
      const td = hor.clone().applyAxisAngle(UP, (r() - 0.5) * 1.6).multiplyScalar(0.8).add(new THREE.Vector3(0, 0.25 + r() * 0.45, 0)).normalize();
      const tl = (0.5 + r() * 0.6) * size, E = Sp.clone().addScaledVector(td, tl);
      const M = Sp.clone().addScaledVector(td, tl * 0.5).add(new THREE.Vector3((r() - 0.5) * 0.25, -0.1, (r() - 0.5) * 0.25).multiplyScalar(size));
      S.curve(new THREE.CatmullRomCurve3([Sp, M, E]), 6, (u) => 0.035 * size * (1 - 0.6 * u), () => s0 * 2, 0.95, 1, obj, ph);
      tier(E, (0.45 + r() * 0.4) * size, s0 * 2.6, 1.0);
    }
  }
  const top = curve.getPointAt(1);
  for (let k = 0; k < 3; k++) tier(top.clone().add(new THREE.Vector3((r() - 0.5) * 1.2, 0.1 + r() * 0.4, (r() - 0.5) * 1.2).multiplyScalar(size)), (0.45 + r() * 0.3) * size, amp * 1.3, 1.0);
}

// ---------- peach tree ----------
/**
 * A peach tree in blossom as in the references. Trunk, roots and branches are brush strokes along a 3D skeleton: a thick
 * twisting gnarled trunk drawn with two strokes, roots over the ground, three or four heavy limbs, kinked branches, bare
 * twig ends that stick out. Blossoms gather in irregular masses with gaps: a pale pink wash first, then dots (deep red
 * outside, pale inside, a few dark hearts). Fallen blossoms lie under it; only a few petals fall.
 */
export function peach(x, z, y0, seed, S, D, petals, obj, size = 1, F = null, ground = true, walkable = false, occ = new Occupancy()) {
  // an old peach in the bonsai manner (user, round 17): a short, thick trunk that twists and bends hard, one stretch
  // nearly level before it rises again; a swollen, knotted foot with big roots; a few long winding limbs, a broken stub
  const r = rng(seed);
  // each tree picks a manner, so the grove is not a row of clones (round 19): leaning, upright, reclining, twin
  const manner = ['lean', 'upright', 'recline', 'twin'][Math.floor(r() * 4)];
  const hJ = 0.75 + r() * 0.55;                                     // height, thickness and spread vary widely
  const bloom = 0.75 + r() * 0.35;                                  // and how heavily it flowers
  const fSize = 0.82 + r() * 0.4, fTone = 0.85 + r() * 0.3, ink = 0.9 + r() * 0.3, knots = Math.floor(r() * 9);   // its own flowers, ink and knots
  const H = (walkable ? 2.3 + r() * 0.8 : 1.5 + r() * 1.2) * size * hJ * (manner === 'upright' ? 1.2 : manner === 'recline' ? 0.85 : 1);
  const ld = r() * Math.PI * 2, ph = r() * 6.28, gw = gnarlW(seed, 1.0);
  const grownTrunk = (base, az, Hh, levelMin) => {
    const P = [base.clone()];
    const tilt = manner === 'lean' ? 0.8 : manner === 'upright' ? 0.15 : 0.35;
    let d = new THREE.Vector3(Math.cos(az) * tilt, 1, Math.sin(az) * tilt).normalize();
    const bendAt = 3 + Math.floor(r() * 6), bendLen = manner === 'recline' ? 4 : manner === 'upright' ? 1 : 2 + Math.floor(r() * 2);
    const turn = (r() < 0.5 ? -1 : 1) * (0.2 + r() * 0.6);
    for (let k = 1; k <= 14; k++) {
      d.applyAxisAngle(UP, turn * 0.3 + (r() - 0.5) * 0.45);
      const level = k >= bendAt && k < bendAt + bendLen;
      if (level) d.y = Math.max(levelMin, d.y - 0.35); else d.y = Math.min(1, d.y + 0.2);
      d.normalize();
      P.push(P[k - 1].clone().addScaledVector(d, (Hh / 14) * (level ? 1.5 : 1)));
    }
    return new THREE.CatmullRomCurve3(P);
  };
  const trunk = grownTrunk(new THREE.Vector3(x, y0 - 0.05, z), ld, H, walkable ? 0.35 : 0.05);
  const r0 = (0.24 + r() * 0.16) * size * (0.8 + 0.3 * hJ);
  const rT = (t) => r0 * (1 - 0.55 * t) * (t < 0.14 ? 1 + (0.14 - t) * 8 : 1) * gw(t * 1.4);
  S.curve(trunk, 60, rT, (t) => 0.02 * t, ink, 0, obj, ph);
  occ.addCurve(trunk, rT, 20);
  // one darker stroke along one side of the trunk, as a painter lays the shadow side (the spiral grain strokes of
  // round 17-18 read as striped snakes round the trunk and were removed, user round 19)
  {
    const side = new THREE.Vector3(-Math.sin(ld), 0, Math.cos(ld)).multiplyScalar(r0 * 0.45);
    const sp = []; for (let k = 0; k <= 10; k++) sp.push(trunk.getPointAt(k / 10 * 0.75).add(side));
    S.curve(new THREE.CatmullRomCurve3(sp), 30, (t) => rT(t * 0.75) * 0.4 * (1 - 0.6 * t), (t) => 0.02 * t, 1.15, 1, obj, ph + 1);
  }
  let trunk2 = null;                                               // a second trunk from the same foot
  if (manner === 'twin') {
    trunk2 = grownTrunk(new THREE.Vector3(x, y0 + 0.1, z), ld + 2 + r(), H * (0.65 + r() * 0.2), 0.2);
    const rT2 = (t) => r0 * 0.7 * (1 - 0.55 * t) * gw(t * 1.4 + 3);
    if (!occ.hits(trunk2, rT2, trunk2.getPointAt(0))) { S.curve(trunk2, 50, rT2, (t) => 0.02 * t, 1.05, 0, obj, ph + 2); occ.addCurve(trunk2, rT2, 16); }
    else trunk2 = null;
  }
  for (let i = 0; i < 6; i++) {                                     // big roots creeping over the ground
    const a = ld + (i / 6) * Math.PI * 2 + r() * 0.6, rd = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const b0 = new THREE.Vector3(x, y0 + 0.25 * size, z).addScaledVector(rd, r0 * 0.6);
    const m = new THREE.Vector3(x, y0 + 0.08, z).addScaledVector(rd, (0.5 + r() * 0.3) * size);
    const b1 = new THREE.Vector3(x, y0 - 0.12, z).addScaledVector(rd.applyAxisAngle(UP, (r() - 0.5) * 0.8), (0.9 + r() * 0.7) * size);   // the tip dives into the ground (no ruled streaks)
    S.curve(new THREE.CatmullRomCurve3([b0, m, b1]), 12, (t) => r0 * 0.5 * (1 - 0.85 * t), () => 0, 1.0, 0, obj, ph);
  }
  for (let k = 0; k < knots; k++) {                                 // burls, knots and moss: small, soft, grey to dark
    const t = 0.05 + r() * 0.75;
    D.add(trunk.getPointAt(t).add(new THREE.Vector3(r() - 0.5, (r() - 0.5) * 0.5, r() - 0.5).multiplyScalar(rT(t) * 1.6)), (0.04 + r() * 0.06) * size, 0, 0.55 + 0.3 * r(), obj, 0.02 * t, r() * 6, 0.8, 0);
  }
  { const t = 0.25 + r() * 0.3; D.add(trunk.getPointAt(t), rT(t) * 0.6, 0, 0.8, obj, 0, r() * 6, 0.6, 3); }   // a dark hollow in the old wood (a soft wash)
  for (let i = 0; i < 110; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 2.6 * size;
    if (F && ground) F.add(new THREE.Vector3(x + Math.cos(a) * d, y0 + 0.025, z + Math.sin(a) * d), (0.11 + r() * 0.07) * size, r() * 6.28, UP, 14 + Math.floor(r() * 2), 0.6 + 0.5 * r(), obj, 0, r() * 6, 1);   // a single fallen petal, flat on the ground
  }
  // blossom as in the references: painted flowers on short stalks along the branches and twigs, buds at the tips,
  // half-open flowers behind them, open flowers further in (face-on, from the side, from behind); paper between them
  let nPetal = 0;
  const flowersAlong = (c, s0, s1, depth) => {
    if (!F) return;
    const len = c.getLength();
    for (let sL = len * (depth >= 2 ? 0.12 : 0.35); sL < len * 0.99; sL += 0.17 * (0.7 + r() * 0.6)) {   // clusters at nodes, twig between
      if (r() > (depth >= 2 ? 0.92 : 0.7) * bloom) continue;
      const t = sL / len, P = c.getPointAt(t), T = c.getTangentAt(t), sw = s0 + (s1 - s0) * t;
      const n = 2 + (r() < 0.45 ? 1 : 0);                            // 2-3 flowers to a cluster
      for (let k = 0; k < n; k++) {
        const out = new THREE.Vector3().crossVectors(T, new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize()).normalize();
        out.addScaledVector(UP, 0.35).normalize();                     // flowers turn a little upwards
        const tip = depth >= 2 ? t : t * 0.7, v = r();
        let cell, sz, red;
        // the outer third of a twig is buds and half-open flowers (user): buds right at the tip, then half open
        // the outer half of a twig is buds and half-open flowers (user)
        const bud = tip > 0.82 ? v < 0.7 : tip > 0.5 ? v < 0.25 : false;
        const half = !bud && (tip > 0.82 ? true : tip > 0.5 ? v < 0.87 : v < 0.08);
        if (bud) { cell = Math.floor(r() * 3); sz = 0.12; red = 0.95 + 0.1 * r(); }
        else if (half) { cell = 3 + Math.floor(r() * 3); sz = 0.17; red = 0.8 + 0.25 * r(); }
        else {
          const w = r();
          cell = w < 0.55 ? 6 + Math.floor(r() * 4) : w < 0.8 ? 10 + Math.floor(r() * 2) : 12 + Math.floor(r() * 2);
          const tq = r(); sz = 0.23; red = tq < 0.12 ? 0.35 : tq < 0.7 ? 0.75 + 0.35 * r() : 1.3 + 0.2 * r();   // pale, pink, and deep red as in the references
        }
        sz *= size * fSize * (0.6 + r() * r() * 0.9 + r() * 0.15);   // sizes vary 0.6-1.6x: no stamped look
        const q = P.clone().addScaledVector(out, sz * 0.32);
        S.curve(new THREE.CatmullRomCurve3([P, P.clone().lerp(q, 0.5), q]), 2, () => 0.004 * size, () => sw, 0.95, 1, obj, ph);   // the stalk
        F.add(q, sz, (r() - 0.5) * 0.5, out, cell, red * fTone, obj, sw, ph + r() * 3);
        if (nPetal < 12 && r() < 0.05) { petals.push(q.x, q.y, q.z, obj); nPetal++; }
      }
    }
  };
  const branch = (from, d0, L, rr, depth, s0) => {
    const segs = depth === 0 ? 7 : depth >= 2 ? 3 : 4;              // main limbs wind in several bends
    const grow = (dStart, len) => {
      const ps = [from.clone()];
      let q = from.clone(), d = dStart.clone();
      for (let k = 1; k <= segs; k++) {
        const w = depth === 0 ? 1.15 : 0.9;
        d.add(new THREE.Vector3((r() - 0.5) * w, (r() - 0.35) * 0.45, (r() - 0.5) * w)).normalize();   // kinks
        if (depth === 0) d.y = Math.max(walkable ? 0.12 : -0.25, Math.min(0.55, d.y));     // old limbs reach out, not up
        q = q.clone().addScaledVector(d, len / segs);
        ps.push(q);
      }
      return new THREE.CatmullRomCurve3(ps);
    };
    const rB = (t) => rr * (1 - 0.7 * t);
    // P4: a limb that would pass through a trunk or another limb grows another way (six tries), then shorter, then
    // (small limbs) not at all; twigs are not tested (they are thin and many)
    let c = grow(d0, L);
    if (depth <= 1) {
      let ok = !occ.hits(c, rB, from);
      occ.stats.tested++;
      if (!ok) occ.stats.rerouted++;
      for (let k = 0; k < 6 && !ok; k++) {
        const nd = d0.clone().add(new THREE.Vector3(r() - 0.5, (r() - 0.3) * 0.6, r() - 0.5).multiplyScalar(1.2)).normalize();
        c = grow(nd, L * (k < 3 ? 1 : 0.7));
        ok = !occ.hits(c, rB, from);
      }
      if (!ok && depth === 1) { occ.stats.dropped++; return; }
      if (!ok) occ.stats.kept++;                                   // a main limb that still touches (kept: the tree needs it)
      occ.addCurve(c, rB);
    }
    const s1 = s0 + 0.5 * L;   // a light breeze: tips move a few tens of centimetres
    // a limb is narrower where it leaves the trunk, so no square end pokes out (P2)
    S.curve(c, depth === 0 ? 30 : depth >= 2 ? 8 : 16, (t) => rr * (1 - 0.7 * t) * (t > 0.85 ? Math.max(0.08, 1 - (t - 0.85) / 0.15) : 1) * (t < 0.1 ? 0.55 + 4.5 * t : 1) * (depth === 0 ? gw(t + 0.3) : 1), (t) => s0 + (s1 - s0) * t, 1.05, depth === 0 ? 0 : 1, obj, ph);
    if (depth < 3) {
      const nb = depth === 0 ? 2 + Math.floor(r() * 2) : depth === 1 ? 2 + Math.floor(r() * 2) : 1 + Math.floor(r() * 2);
      for (let i = 0; i < nb; i++) {
        const t = 0.35 + r() * 0.65, Pb = c.getPointAt(t), T = c.getTangentAt(t);
        const nd = T.clone().add(new THREE.Vector3(r() - 0.5, r() * 0.5, r() - 0.5).multiplyScalar(1.3)).normalize();
        branch(Pb, nd, L * (depth === 2 ? 0.45 : 0.55) * (0.8 + r() * 0.45), Math.max(0.006 * size, rr * 0.5), depth + 1, s0 + (s1 - s0) * t);
      }
    }
    if (depth >= 1) flowersAlong(c, s0, s1, depth);
  };
  const nP = 2 + Math.floor(r() * (manner === 'upright' ? 3 : 2));   // a few long winding limbs (2-4)
  const reach = 0.75 + r() * 0.6;
  if (trunk2) for (let i = 0; i < 2; i++) {
    const t = 0.6 + r() * 0.4, az = ld + 2 + (i - 0.5) * 1.6 + r() * 0.5, el = (walkable ? 0.2 : 0) + r() * 0.4;
    branch(trunk2.getPointAt(t), new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)), (1.6 + r()) * size * reach, r0 * 0.45, 0, 0.03 * t);
  }
  for (let i = 0; i < nP; i++) {
    const t = (walkable ? 0.78 : 0.5) + r() * (walkable ? 0.22 : 0.5), Pt = trunk.getPointAt(t);
    const az = ld + (i / nP) * Math.PI * 2 + r() * 0.9, el = (walkable ? 0.2 : -0.05) + r() * 0.4;
    branch(Pt, new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)), (2.2 + r() * 1.1) * size * reach, r0 * 0.6, 0, 0.03 * t);
  }
  branch(trunk.getPointAt(1), trunk.getTangentAt(1), (1.4 + r() * 0.6) * size, r0 * 0.45, 0, 0.03);   // the leader
  {                                                                 // a broken stub, dead wood
    const t = 0.3 + r() * 0.3, P = trunk.getPointAt(t), a = ld + Math.PI + r();
    const e = P.clone().add(new THREE.Vector3(Math.cos(a), 0.4, Math.sin(a)).normalize().multiplyScalar((0.35 + r() * 0.3) * size));
    S.curve(new THREE.CatmullRomCurve3([P, P.clone().lerp(e, 0.5).add(new THREE.Vector3(0, 0.05, 0)), e]), 8, (u) => rT(t) * 0.45 * (1 - 0.6 * u) * (u > 0.8 ? 0.6 + 0.4 * Math.abs(Math.sin(u * 60)) : 1), () => 0, 1.1, 0, obj, ph);   // a ragged break
  }
}

// ---------- grass and reeds ----------
/** A tuft of blades (grass) or reeds (taller, more upright); blades bend more at the tip in the breeze. */
export function tuft(x, z, y0, seed, Q, obj, opts = {}) {
  const r = rng(seed);
  const n = opts.n ?? 6 + Math.floor(r() * 5), hMin = opts.h ?? 0.3, hVar = opts.hVar ?? 0.35, spread = opts.spread ?? 1.1;
  const ph = r() * 6.28;
  for (let i = 0; i < n; i++) {
    const az = r() * Math.PI * 2, el = Math.PI / 2 - (0.15 + r() * spread * 0.6);
    const d = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    const L = hMin + r() * hVar;
    const base = new THREE.Vector3(x + (r() - 0.5) * 0.15, y0 - 0.02, z + (r() - 0.5) * 0.15);
    const mid = base.clone().addScaledVector(d, L * 0.5);
    const d2 = d.clone().add(new THREE.Vector3(Math.cos(az), -0.5, Math.sin(az)).multiplyScalar(0.35 * spread)).normalize();
    const tip = mid.clone().addScaledVector(d2, L * 0.5);
    const side = sideOf(d, r, 0.8);
    const cell = Math.floor(r() * 4), amp = (opts.sway ?? 0.7) * L;
    Q.strip([[base, 0, 0], [mid, 0.5, amp * 0.3], [tip, 1, amp]], side, L * (opts.width ?? 0.06), cell / 4, (cell + 1) / 4, 0.7 + r() * 0.3, obj, ph + r());
  }
}
