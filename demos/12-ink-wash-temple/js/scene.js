// The test scene: a two-tier temple on a low mound, a flight of stone slabs up to it, bamboo, shrubs and grass as
// brush-drawn cards, three far mountains fading into mist. Units: metres, +z towards the starting viewer.

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { OBJ_N, shared, setObj, flushObj, flowerMaterial, inkMaterial, cardMaterial, leafMaterial, strokeMaterial, floatMaterial, impostorMaterial, dotMaterial, petalMaterial, waterMaterial, fallMaterial, sunMaterial, smokeMaterial, shoreX } from './ink.js';
import { constAttr, taperTube, QuadBuf, DotBuf, StrokeBuf, FlowerBuf, Occupancy, bambooClump, pine, peach, tuft } from './flora.js';
import { rng, drawShrub, drawGroundMarks, drawLeafAtlas, drawWheelAtlas, drawPineCard, drawBladeAtlas, drawGooseAtlas, drawCarp, drawMist, drawStrokeAtlas, drawWashBlot, drawFlowerAtlas } from './brush.js';

export const HILL = { top: 2.5, plateau: 3.8, foot: 9.8 };
export const STAIRS = { n: 12, zBottom: 9.3, zTop: 3.85 };
const DZ = (STAIRS.zBottom - STAIRS.zTop) / (STAIRS.n - 1);
const stepTop = (i) => ((i + 1) / STAIRS.n) * HILL.top;

// ---------- small value noise for geometry ----------
function hash(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm(x, y, o = 5) { let s = 0, a = 0.5, n = 0; for (let i = 0; i < o; i++) { s += a * vnoise(x, y); n += a; x = x * 2.03 + 1.7; y = y * 2.03 + 9.2; a *= 0.5; } return s / n; }
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------- ground height ----------
export function hillH(x, z) {
  const r = Math.hypot(x, z);
  const hl = Math.min(1, Math.max(0, (HILL.foot - r) / (HILL.foot - HILL.plateau)));
  let h = HILL.top * hl * hl * (3 - 2 * hl);
  h += (fbm(x * 0.35, z * 0.35) - 0.5) * 0.7 * hl * (1 - hl) * 4;
  if (z > STAIRS.zTop - 0.6 && z < STAIRS.zBottom + 0.8) { // the flight sits in a bed that follows its slope
    const s = (STAIRS.zBottom - z) / (STAIRS.zBottom - STAIRS.zTop);
    const line = Math.max(0, ((s * (STAIRS.n - 1) + 1) / STAIRS.n) * HILL.top - 0.16);
    const w = 1 - sstep(1.15, 2.1, Math.abs(x));
    h = h + (line - h) * w;
  }
  return Math.max(0, h);
}

/** Height the viewer stands on: the mound, or the top of the stone slab under the feet. */
export function groundY(x, z) {
  let h = hillH(x, z);
  if (Math.abs(x) < 1.05 && z > STAIRS.zTop - 0.3 && z < STAIRS.zBottom + 0.3) {
    const i = Math.max(0, Math.min(STAIRS.n - 1, Math.round((STAIRS.zBottom - z) / DZ)));
    h = Math.max(h, stepTop(i));
  }
  if (Math.abs(x) < 0.8 && z > 2.25 && z < 2.7) h = Math.max(h, HILL.top + 0.3);
  return h;
}

// ---------- East Asian curved roof (procedural recipes/asian-curved-roof.md) ----------
function roofY(u, v, o) {
  const ax = Math.max(0, (Math.abs(u) - o.ridge) / (1 - o.ridge)), az = Math.abs(v);
  const t = Math.max(ax, az), corner = Math.min(ax, az);
  return o.H * Math.pow(1 - t, o.p) + o.L * o.H * sstep(o.t0, 1, t) * (o.base + (1 - o.base) * Math.pow(corner, o.q));
}
export function roofGeometry(w, d, o, n = 40, thick = 0.14) {
  const pos = [], idx = (i, j) => j * (n + 1) + i;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const u = (i / n) * 2 - 1, v = (j / n) * 2 - 1;
    pos.push([(u * w) / 2, roofY(u, v, o), (v * d) / 2]);
  }
  const tri = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = idx(i, j), b = idx(i + 1, j), c = idx(i, j + 1), e = idx(i + 1, j + 1);
    const uc = ((i + 0.5) / n) * 2 - 1, vc = ((j + 0.5) / n) * 2 - 1;
    if (uc * vc > 0) tri.push([a, c, e], [a, e, b]); else tri.push([a, c, b], [b, c, e]); // diagonals on the hips
  }
  const make = (flip, dy) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos.flatMap((p) => [p[0], p[1] + dy, p[2]]), 3));
    g.setIndex(tri.flatMap((t) => (flip ? [t[0], t[2], t[1]] : t)));
    g.computeVertexNormals();
    return g.toNonIndexed();
  };
  const top = make(false, 0), bot = make(true, -thick);
  // fascia: the eave edge, both windings so the outward face is always front-facing
  const ring = [];
  for (let i = 0; i < n; i++) ring.push(idx(i, 0));
  for (let j = 0; j < n; j++) ring.push(idx(n, j));
  for (let i = n; i > 0; i--) ring.push(idx(i, n));
  for (let j = n; j > 0; j--) ring.push(idx(0, j));
  const f = [];
  for (let k = 0; k < ring.length; k++) {
    const p = pos[ring[k]], q = pos[ring[(k + 1) % ring.length]];
    const P = [p[0], p[1], p[2]], Q = [q[0], q[1], q[2]], Pb = [p[0], p[1] - thick, p[2]], Qb = [q[0], q[1] - thick, q[2]];
    f.push(...P, ...Pb, ...Q, ...Q, ...Pb, ...Qb, ...P, ...Q, ...Pb, ...Q, ...Qb, ...Pb);
  }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.Float32BufferAttribute(f, 3));
  fg.computeVertexNormals();
  return mergeGeometries([top, bot, fg]);
}
function hipCurves(w, d, o, s0) {
  const out = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const pts = [];
    for (let k = 0; k <= 14; k++) {
      const s = s0 + ((1 - s0) * k) / 14;
      pts.push(new THREE.Vector3((sx * s * w) / 2, roofY(s, s, o) + 0.05, (sz * s * d) / 2));
    }
    pts.push(new THREE.Vector3((sx * 1.05 * w) / 2, roofY(1, 1, o) + 0.22, (sz * 1.05 * d) / 2)); // the corner curls up
    out.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, 0.055, 6, false));
  }
  return out;
}

// ---------- far mountains ----------
export function mountainGeometry(H, R, seed) {
  const S = R * 1.5;
  const g = new THREE.PlaneGeometry(S * 2, S * 2, 110, 110);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const r = Math.hypot(x * 1.1, z * 0.8) / R;
    const core = Math.max(0, 1 - r);
    const rid = 1 - Math.abs(fbm(x / R * 3 + seed, z / R * 3 - seed, 5) * 2 - 1);
    p.setY(i, H * Math.pow(core, 1.5) * (0.65 + 0.55 * rid) - 2);
  }
  g.computeVertexNormals();
  return g;
}

// ---------- objects: each has a reveal slot (ink.js objTex) ----------
// kind: 'always' (never painted away), 'far' (painted on page load, stays), 'near' (painted within reach, withdrawn
// beyond it), 'ground' (washes lying on the ground: shown from afar, withdrawn when the viewer comes close)
export const objects = [];
export function newObj(name, kind, cx, cz, order = 1) {
  const o = { id: objects.length, name, kind, cx, cz, y0: 1e9, y1: -1e9, order, p: 0, target: 0, start: 0 };
  objects.push(o);
  return o;
}
newObj('always', 'always', 0, 0);   // slot 0
objects[0].y0 = -100; objects[0].y1 = 1000;

/** Land the viewer may stand on: inside the walk circle, on land (not in the lake), off the temple platform. */
export const AREA = { x: -2, z: 8, r: 19 };
export function onLand(x, z) { return x < shoreX(z) - 0.7; }

/** A smooth sphere to displace into rocks (the stock icosahedron has split vertices, which shade as flat facets). */
function blob(detail = 4) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  return mergeVertices(g);
}

/** Karst cliffs as in the references: pillar peaks with near-vertical walls, uneven tops and ledges. */
function karstGeometry(W, D, peaks, seed) {
  const g = new THREE.PlaneGeometry(W, D, Math.round(W / 1.6), Math.round(D / 1.6));
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    let h = 0;
    for (const k of peaks) {
      const d = Math.hypot(x - k.x, (z - k.z) * 1.3) + (fbm(x * 0.06 + seed, z * 0.06 - seed, 4) - 0.5) * k.r * 0.7;
      const f = 1 - sstep(k.r * 0.55, k.r, d);                                   // steep walls
      const top = k.H * (0.8 + 0.2 * fbm(x * 0.09 + k.x, z * 0.09 + seed, 3));
      let hh = top * f;
      hh -= (hh % 7) * 0.35 * fbm(x * 0.2, z * 0.2 + k.z, 2);                     // ledges
      h = Math.max(h, hh);
    }
    h = Math.max(h, 8 * fbm(x * 0.03 + seed, z * 0.03, 4) * (1 - Math.abs(z) / (D * 0.5)));   // a low foothill band
    p.setY(i, h - 3);
  }
  g.computeVertexNormals();
  return g;
}
/** Far hills: rounded humps in a long range (the misty layered hills of the references). */
function hillsGeometry(W, D, n, Hmin, Hmax, seed) {
  const r = rng(seed);
  const humps = [];
  for (let i = 0; i < n; i++) humps.push({ x: (r() - 0.5) * W * 0.9, z: (r() - 0.5) * D * 0.5, r: W / n * (0.8 + r() * 0.8), H: Hmin + r() * (Hmax - Hmin) });
  const g = new THREE.PlaneGeometry(W, D, Math.round(W / 3), Math.round(D / 3));
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    let h = 0;
    for (const k of humps) { const d = Math.hypot((x - k.x) / k.r, (z - k.z) / (k.r * 0.7)); h = Math.max(h, k.H * Math.exp(-d * d * 1.6) * (0.9 + 0.2 * fbm(x * 0.02 + seed, z * 0.02, 3))); }
    p.setY(i, h - 3);
  }
  g.computeVertexNormals();
  return g;
}

export function buildScene() {
  const scene = new THREE.Scene();
  const parts = new Map();
  let cur = objects[0];
  const grow = (o, geo) => { geo.computeBoundingBox(); const b = geo.boundingBox; o.y0 = Math.min(o.y0, b.min.y); o.y1 = Math.max(o.y1, b.max.y); };
  const add = (key, g, obj = cur, phase = 0) => {
    if (typeof obj === 'number') obj = objects[obj];
    let geo = g.index ? g.toNonIndexed() : g;
    if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    if (!geo.getAttribute('aSway')) constAttr(geo, 'aSway', 0);
    constAttr(geo, 'aObj', obj.id);
    constAttr(geo, 'aPhase', phase);
    grow(obj, geo);
    if (!parts.has(key)) parts.set(key, []);
    parts.get(key).push(geo);
  };
  const box = (key, w, h, d, x, y, z, ry = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (ry) g.rotateY(ry); g.translate(x, y, z); add(key, g); };
  const cyl = (key, r0, r1, h, x, y, z, seg = 10) => { const g = new THREE.CylinderGeometry(r1, r0, h, seg); g.translate(x, y + h / 2, z); add(key, g); };
  const rnd = rng(12);
  const colliders = [];

  cur = newObj('temple', 'near', 0, 0, -1);
  // ----- temple -----
  const y1 = HILL.top + 0.45;
  box('base', 4.6, 0.55, 4.6, 0, HILL.top + 0.17, 0);
  box('stairs', 1.6, 0.3, 0.34, 0, HILL.top + 0.15, 2.46);
  box('wall', 3.0, 2.0, 3.0, 0, y1 + 1.0, 0);
  box('dark', 0.95, 1.55, 0.06, 0, y1 + 0.78, 1.52);
  for (const s of [-1, 1]) {
    box('win', 0.55, 0.75, 0.05, s * 1.0, y1 + 1.15, 1.52);
    box('win', 0.55, 0.75, 0.05, s * 0.75, y1 + 1.15, -1.52);
    box('win', 0.05, 0.75, 0.55, s * 1.52, y1 + 1.15, 0.7);
    box('win', 0.05, 0.75, 0.55, s * 1.52, y1 + 1.15, -0.7);
    for (const k of [-0.18, 0, 0.18]) box('wood', 0.03, 0.75, 0.07, s * 1.0 + k, y1 + 1.15, 1.54);
  }
  const ring = (key, half, y, h, t) => { // four beams around a square
    box(key, half * 2 + t, h, t, 0, y, half); box(key, half * 2 + t, h, t, 0, y, -half);
    box(key, t, h, half * 2, half, y, 0); box(key, t, h, half * 2, -half, y, 0);
  };
  const cols1 = [-1.75, -0.6, 0.6, 1.75];
  for (const a of cols1) for (const s of [-1.75, 1.75]) { cyl('wood', 0.085, 0.08, 2.05, a, y1, s, 8); if (Math.abs(a) < 1.7) cyl('wood', 0.085, 0.08, 2.05, s, y1, a, 8); }
  ring('wood', 1.75, y1 + 1.95, 0.16, 0.14);
  box('dark', 3.6, 0.22, 3.6, 0, y1 + 2.1, 0);
  // veranda railing, open in front of the door
  for (let t = -2.2; t <= 2.21; t += 0.55) {
    cyl('wood', 0.035, 0.035, 0.62, t, y1, -2.2, 6);
    cyl('wood', 0.035, 0.035, 0.62, -2.2, y1, t, 6);
    cyl('wood', 0.035, 0.035, 0.62, 2.2, y1, t, 6);
    if (Math.abs(t) > 0.8) cyl('wood', 0.035, 0.035, 0.62, t, y1, 2.2, 6);
  }
  for (const yy of [0.32, 0.6]) {
    box('wood', 4.4, 0.05, 0.05, 0, y1 + yy, -2.2);
    box('wood', 0.05, 0.05, 4.4, -2.2, y1 + yy, 0);
    box('wood', 0.05, 0.05, 4.4, 2.2, y1 + yy, 0);
    box('wood', 1.4, 0.05, 0.05, -1.5, y1 + yy, 2.2);
    box('wood', 1.4, 0.05, 0.05, 1.5, y1 + yy, 2.2);
  }
  const R1 = { H: 0.9, p: 1.8, L: 0.34, t0: 0.7, q: 4, base: 0.08, ridge: 0 };
  const e1 = y1 + 2.2;
  add('roof', roofGeometry(5.4, 5.4, R1, 40, 0.1).translate(0, e1, 0));
  hipCurves(5.4, 5.4, R1, 0.42).forEach((g) => add('hip', g.translate(0, e1, 0)));
  // second tier
  const y2 = e1 + 0.5;
  box('wall', 2.1, 1.3, 2.1, 0, y2 + 0.65, 0);
  for (const s of [-1, 1]) {
    box('win', 0.42, 0.55, 0.05, s * 0.5, y2 + 0.75, 1.07);
    box('win', 0.42, 0.55, 0.05, s * 0.5, y2 + 0.75, -1.07);
    box('win', 0.05, 0.55, 0.42, 1.07 * s, y2 + 0.75, 0.5);
    box('win', 0.05, 0.55, 0.42, 1.07 * s, y2 + 0.75, -0.5);
  }
  for (const a of [-1.1, 0, 1.1]) for (const s of [-1.1, 1.1]) { cyl('wood', 0.07, 0.065, 1.35, a, y2, s, 8); if (a === 0) cyl('wood', 0.07, 0.065, 1.35, s, y2, a, 8); }
  for (let t = -1.45; t <= 1.46; t += 0.48) {
    for (const [x, z] of [[t, -1.45], [t, 1.45], [-1.45, t], [1.45, t]]) cyl('wood', 0.03, 0.03, 0.42, x, y2, z, 6);
  }
  ring('wood', 1.45, y2 + 0.38, 0.05, 0.05);
  ring('wood', 1.1, y2 + 1.3, 0.13, 0.12);
  box('dark', 2.55, 0.2, 2.55, 0, y2 + 1.42, 0);
  const R2 = { H: 1.05, p: 1.8, L: 0.38, t0: 0.7, q: 4, base: 0.08, ridge: 0 };
  const e2 = y2 + 1.5;
  add('roof', roofGeometry(4.1, 4.1, R2, 40, 0.1).translate(0, e2, 0));
  hipCurves(4.1, 4.1, R2, 0.08).forEach((g) => add('hip', g.translate(0, e2, 0)));
  // spire: base, pole, rings, finial
  const apex = e2 + R2.H;
  cyl('spire', 0.24, 0.17, 0.38, 0, apex - 0.18, 0);
  cyl('spire', 0.045, 0.035, 2.1, 0, apex + 0.2, 0, 6);
  for (let k = 0; k < 6; k++) { const rr = 0.2 - k * 0.018; cyl('spire', rr, rr, 0.06, 0, apex + 0.5 + k * 0.22, 0, 12); }
  cyl('spire', 0.08, 0.0, 0.45, 0, apex + 2.05, 0, 8);


  // ----- stone slabs up the mound (part of the temple object) -----
  for (let i = 0; i < STAIRS.n; i++) {
    const z = STAIRS.zBottom - i * DZ, top = stepTop(i);
    box('stairs', 2.0 + (rnd() - 0.5) * 0.3, 0.32, 0.62, (rnd() - 0.5) * 0.14, top - 0.16, z, (rnd() - 0.5) * 0.07);
  }
  // incense burner in front of the temple: a bronze ding on three legs; no smoke (user)
  const burner = newObj('burner', 'near', 1.9, 3.15, -1);
  {
    const prof = [[0, 0], [0.3, 0.02], [0.36, 0.2], [0.34, 0.38], [0.38, 0.42], [0.36, 0.45], [0.0, 0.45]].map(([a, b]) => new THREE.Vector2(a, b));
    const g = new THREE.LatheGeometry(prof, 14).translate(1.9, HILL.top + 0.22, 3.15);
    add('bronze', g, burner);
    for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2; const l = new THREE.CylinderGeometry(0.04, 0.05, 0.24, 6).translate(1.9 + Math.cos(a) * 0.24, HILL.top + 0.12, 3.15 + Math.sin(a) * 0.24); add('bronze', l, burner); }
    for (const s of [-1, 1]) add('bronze', new THREE.TorusGeometry(0.08, 0.02, 5, 10).rotateY(Math.PI / 2).translate(1.9 + s * 0.3, HILL.top + 0.75, 3.15), burner);
    colliders.push({ x: 1.9, z: 3.15, r: 0.55 });
  }

  // ----- the mound (polar grid so its rim is round): painted with the far layer -----
  cur = newObj('mound', 'far', 0, 0, -1);
  {
    const RINGS = 64, SEG = 160, RMAX = 12.5, pos = [], ind = [];
    pos.push(0, hillH(0, 0), 0);
    for (let i = 1; i <= RINGS; i++) {
      const rr = RMAX * Math.pow(i / RINGS, 1.15);
      for (let j = 0; j < SEG; j++) {
        const a = (j / SEG) * Math.PI * 2, x = Math.sin(a) * rr, z = Math.cos(a) * rr;
        pos.push(x, hillH(x, z), z);
      }
    }
    const id = (i, j) => (i === 0 ? 0 : 1 + (i - 1) * SEG + (j % SEG));
    for (let j = 0; j < SEG; j++) ind.push(0, id(1, j), id(1, j + 1));
    for (let i = 1; i < RINGS; i++) for (let j = 0; j < SEG; j++) {
      const a = id(i, j), b = id(i, j + 1), c = id(i + 1, j), d = id(i + 1, j + 1);
      ind.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(ind);
    g.computeVertexNormals();
    add('hill', g);
  }
  add('ground', new THREE.PlaneGeometry(900, 900, 1, 1).rotateX(-Math.PI / 2).translate(0, -0.02, 0), objects[0]);

  // ----- 3D plants within reach -----
  const leaves = new QuadBuf(), pads = new QuadBuf(), blades = new QuadBuf(), washes = new QuadBuf(), dots = new DotBuf(), strokes = new StrokeBuf(), flowers = new FlowerBuf(), petals = [];
  // a wet ink wash lying on the ground under a tree or a rock group (a ground wash: withdrawn when the viewer is close)
  const groundWash = (name, x, z, w) => {
    const o = newObj(name, 'ground', x, z, 1);
    const y = hillH(x, z) + 0.03;
    washes.strip([[new THREE.Vector3(x, y, z - w * 0.4), 0, 0], [new THREE.Vector3(x, y, z + w * 0.4), 1, 0]], new THREE.Vector3(1, 0, 0), w * 0.5, 0, 1, 1.1, o.id, 0, 0, 1);
    o.y0 = y - 0.1; o.y1 = y + 0.1;
  };
  [{ x: -4.2, z: 0.6, n: 4 }, { x: -5.6, z: -2.4, n: 3 }, { x: 4.6, z: -3.4, n: 3 }, { x: -3.1, z: 5.4, n: 3 }].forEach((cl, i) => {
    const o = newObj(`bamboo${i}`, 'near', cl.x, cl.z, 1);
    bambooClump(cl.x, cl.z, hillH, cl.n, 500 + i * 17, add, leaves, o.id);
    o.y0 = Math.min(o.y0, hillH(cl.x, cl.z)); o.y1 = Math.max(o.y1, o.y0 + 9.5);
    colliders.push({ x: cl.x, z: cl.z, r: 0.85 });
  });
  // the peach grove fills the west / south-west corner of the walking area (user: a grove in one corner)
  const grove = [], keepOut = [[-13.5, 5.5, 2.4], [-18, 12, 2.6], [-15.5, 22.4, 2.4]];
  { const gr = rng(77); let tries = 0;
    while (grove.length < 11 && tries++ < 600) {
      const x = -21 + gr() * 14, z = 3 + gr() * 23;
      if (Math.hypot(x - AREA.x, z - AREA.z) > AREA.r - 0.5 || !onLand(x, z)) continue;
      if (x > -8 && z > 13) continue;                                         // keep the start and the path clear
      if (keepOut.some(([a, b, rr]) => Math.hypot(a - x, b - z) < rr)) continue;
      if (grove.some(([a, b]) => Math.hypot(a - x, b - z) < 3.5)) continue;
      grove.push([x, z]);
    } }
  // a ring of 3D trees just outside the bound, so no card is ever close enough to read as flat
  const outer = [];
  { const gr = rng(78); let tries = 0;
    while (outer.length < 16 && tries++ < 900) {
      const x = -20 - gr() * 15, z = -8 + gr() * 44;
      const d = Math.hypot(x - AREA.x, z - AREA.z);
      if (d < AREA.r + 1 || d > AREA.r + 16 || !onLand(x, z) || outer.some(([a, b]) => Math.hypot(a - x, b - z) < 3.6)) continue;
      outer.push([x, z]);
    } }
  const nInner = grove.length;
  grove.push(...outer);
  const groveTufts = [];
  const groveOcc = new Occupancy();                                  // P4: limbs of neighbouring trees avoid each other too
  grove.forEach(([x, z], i) => {
    const o = newObj(`peach${i}`, i < nInner ? 'near' : 'far', x, z, 1);   // the ring outside the bound stays painted
    peach(x, z, 0, 900 + i * 31, strokes, dots, petals, o.id, 0.85 + ((i * 37) % 10) / 22, flowers, true, i < nInner, groveOcc);   // inside the bound: limbs above the eye
    groundWash(`peachwash${i}`, x, z, 4.5 + (i % 3));
    o.y0 = 0; o.y1 = Math.max(o.y1, 5);
    colliders.push({ x, z, r: 0.7 });
    for (let k = 0; k < 3; k++) { const a = i * 1.7 + k * 2.1, d = 0.9 + k * 0.35; groveTufts.push([x + Math.cos(a) * d, z + Math.sin(a) * d]); }
  });
  // pines scattered round the area, some with twin trunks (a pine wood, not a row); rocks and tufts gather at their feet
  const PINES = [[14.6, 2.5, 0.1, 1.0, 1], [10.0, 17.0, 0.0, 0.95, 0], [9.8, -7.5, 0.6, 0.9, 1], [-6.5, -11.5, 2.4, 1.05, 0], [2.5, -13.6, 1.6, 0.85, 1], [-17, -3.5, 2.9, 1.0, 0], [-9.5, 25.6, 1.2, 0.95, 1], [-21, 20, 3.4, 0.9, 0]];
  PINES.forEach(([x, z, az, sz, twin], i) => {
    const o = newObj(`pine${i}`, 'near', x, z, 1);
    pine(x, z, 0.3, 700 + i * 13, strokes, pads, dots, o.id, az, sz);
    if (twin) pine(x + 0.3, z + 0.2, 0.3, 750 + i * 13, strokes, pads, dots, o.id, az + 0.9, sz * 0.72);
    groundWash(`pinewash${i}`, x, z, 4);
    o.y0 = 0; o.y1 = Math.max(o.y1, 9);
    colliders.push({ x, z, r: 0.9 });
  });

  { const gr = rng(79), ring = []; let tries = 0;
    while (ring.length < 12 && tries++ < 1500) {
      const a = gr() * Math.PI * 2, d = AREA.r + 2 + gr() * 13;
      const x = AREA.x + Math.cos(a) * d, z = AREA.z + Math.sin(a) * d;
      if (!onLand(x - 2, z) || (x < -18 && z > -10 && z < 36) || ring.some(([p, q]) => Math.hypot(p - x, q - z) < 5) || Math.hypot(x, z) < 12) continue;
      ring.push([x, z]);
    }
    ring.forEach(([x, z], i) => {
      const o = newObj(`ringpine${i}`, 'far', x, z, 1);
      pine(x, z, 0.3, 1700 + i * 13, strokes, pads, dots, o.id, gr() * 6.28, 0.9 + gr() * 0.35);
      if (i % 3 === 0) pine(x + 0.4, z + 0.3, 0.3, 1750 + i * 13, strokes, pads, dots, o.id, gr() * 6.28, 0.7);
      o.y0 = 0; o.y1 = Math.max(o.y1, 10);
    });
  }

  // ----- rocks: scholar rock in the grove, boulders on the shore and round the edge -----
  const rock = (name, x, z, sx, sy, sz, seed, tall = false) => {
    const o = newObj(name, 'near', x, z, -1);
    const g = blob(5);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const n = fbm(vx * 1.6 + seed, vz * 1.6 + vy * 1.3 - seed, 5);
      const rid = tall ? 1 - Math.abs(fbm(vy * 2.4 + seed, vx * 2 + vz, 4) * 2 - 1) : 0;
      let k = 0.7 + n * 0.6 - rid * 0.25;
      k = k * 0.45 + (Math.floor(k * 5) / 5) * 0.55;                       // faceted planes, as painted rock is
      p.setXYZ(i, vx * k * sx, Math.max(-0.15, vy) * k * sy + sy * 0.15, vz * k * sz);
    }
    g.computeVertexNormals();
    g.translate(x, -0.05, z);
    add('rock', g, o);
    groundWash(`${name}wash`, x, z, Math.max(sx, sz) * 3);                // an ink pool at the foot
    colliders.push({ x, z, r: Math.max(sx, sz) * 0.95 });
  };
  rock('scholar', -13.5, 5.5, 0.9, 2.6, 0.8, 3.3, true);
  rock('rock1', 15.6, 4.6, 0.75, 0.5, 0.7, 1.1);   // smaller and out of the lake view's corner
  rock('rock2', 12.0, 15, 1.0, 0.6, 0.9, 2.2);
  rock('rock3', -7.5, 24.8, 1.1, 0.7, 0.9, 4.4);
  rock('rock7', -3.6, 15.4, 0.7, 0.45, 0.6, 8.8);
  rock('rock4', -18, 12, 1.8, 1.3, 1.5, 5.5);
  rock('rock5', -15.5, 22.4, 1.6, 0.7, 1.4, 6.6);
  rock('rock6', -7.5, -8.5, 1.3, 1.0, 1.2, 7.7);
  PINES.forEach(([x, z, az], i) => {                                      // a rock or two at each pine's foot
    const a = az + Math.PI * 0.8;
    rock(`pinerock${i}`, x + Math.cos(a) * 1.2, z + Math.sin(a) * 1.2, 0.9 + (i % 3) * 0.25, 0.55 + (i % 2) * 0.3, 0.8, 11 + i);
    if (i % 2) rock(`pinerock${i}b`, x + Math.cos(a + 1.4) * 1.5, z + Math.sin(a + 1.4) * 1.5, 0.6, 0.4, 0.55, 21 + i);
  });

  // ----- grass and reeds (3D blades) -----
  const tufts = groveTufts.filter(([x, z]) => onLand(x, z) && Math.hypot(x - AREA.x, z - AREA.z) < AREA.r + 9);
  for (let z = 4.2; z < 10.2; z += 0.9) for (const sx of [-1, 1]) if (rnd() < 0.7) tufts.push([sx * (1.25 + rnd() * 0.35), z]);
  for (let i = 0; i < 26; i++) { const a = rnd() * Math.PI * 2, r = 8 + rnd() * 10; const x = AREA.x + Math.sin(a) * r, z = AREA.z + Math.cos(a) * r; if (onLand(x, z)) tufts.push([x, z]); }
  for (let i = 0; i < 16; i++) { const a = rnd() * Math.PI * 2, r = 4.6 + rnd() * 4; const x = Math.sin(a) * r, z = Math.cos(a) * r; if (!(z > 3 && Math.abs(x) < 1.6)) tufts.push([x, z]); }
  PINES.forEach(([x, z], i) => { for (let k = 0; k < 3; k++) { const a = i * 2.1 + k * 2.2; tufts.push([x + Math.cos(a) * (1.1 + k * 0.3), z + Math.sin(a) * (1.1 + k * 0.3)]); } });
  const big = [[-2.6, 16.6], [2.9, 16.2], [-1.8, 17.6], [3.6, 17.8], [-4.2, 15.9], [-0.8, 22.9], [-5.4, 22.6], [1.4, 22.2]];   // near layers at the start and on the south bank
  tufts.forEach(([x, z], i) => { const o = newObj(`grass${i}`, 'near', x, z, 1); tuft(x, z, hillH(x, z), 300 + i, blades, o.id); o.y0 = hillH(x, z); o.y1 = o.y0 + 0.7; });
  big.forEach(([x, z], i) => { const o = newObj(`tall${i}`, 'near', x, z, 1); tuft(x, z, 0, 400 + i, blades, o.id, { n: 12, h: 0.55, hVar: 0.5 }); o.y0 = 0; o.y1 = 1.1; });
  // reeds and grass in clumps all along the water's edge (east bank by z, south bank by x)
  const bankAt = (x) => { let a = 18, b = 45; for (let k = 0; k < 30; k++) { const m = (a + b) / 2; if (shoreX(m) > x) a = m; else b = m; } return (a + b) / 2; };
  const banks = [];
  for (let z = -8; z < 20; z += 1.3) banks.push([shoreX(z), z]);
  for (let x = 4; x > -16; x -= 1.4) banks.push([x, bankAt(x)]);
  banks.forEach(([bx, bz], k) => {
    if (rnd() < 0.25 || Math.hypot(bx - AREA.x, bz - AREA.z) > 26) return;
    const x = bx - 0.3 + rnd() * 0.9, z = bz + (rnd() - 0.5) * 0.8;
    const o = newObj(`reed${k}`, 'near', x, z, 1);
    tuft(x, z, 0, 800 + k, blades, o.id, { n: 9, h: 0.9, hVar: 0.9, spread: 0.5, sway: 0.45, width: 0.035 });
    for (let g = 0; g < 1 + Math.floor(rnd() * 2); g++) tuft(x - 0.5 - rnd() * 0.8, z + (rnd() - 0.5) * 1.2, 0, 850 + k * 3 + g, blades, o.id);
    o.y0 = 0; o.y1 = 1.9;
  });

  // ----- far: mountains, cliffs and waterfall, islet with a pavilion -----
  // far mountains: karst cliffs in the middle distance (north, west), misty rounded ranges behind them (all sides)
  const karst = (key, x, z, W, D, peaks, seed, ry = 0) => { const o = newObj(key, 'far', x, z, -1); const g = karstGeometry(W, D, peaks, seed); if (ry) g.rotateY(ry); add(key, g.translate(x, 0, z), o); };
  const hills = (key, x, z, W, D, n, h0, h1, seed, ry = 0) => { const o = newObj(key, 'far', x, z, -1); const g = hillsGeometry(W, D, n, h0, h1, seed); if (ry) g.rotateY(ry); add(key, g.translate(x, 0, z), o); };
  karst('k1', 20, -122, 230, 46, [{ x: 14, z: 6, r: 17, H: 72 }, { x: -12, z: -4, r: 13, H: 52 }, { x: -40, z: 3, r: 15, H: 64 }, { x: -70, z: -6, r: 12, H: 46 }, { x: 40, z: -8, r: 14, H: 58 }, { x: 62, z: 4, r: 11, H: 40 }, { x: 88, z: -4, r: 15, H: 55 }], 2.3);
  karst('k2', -135, -40, 150, 44, [{ x: -50, z: 0, r: 14, H: 60 }, { x: -18, z: 6, r: 12, H: 48 }, { x: 14, z: -5, r: 16, H: 70 }, { x: 44, z: 4, r: 12, H: 44 }], 5.1, Math.PI / 2);
  hills('h1', 0, -270, 700, 90, 9, 50, 95, 1.3);
  hills('h2', 320, -60, 120, 380, 6, 28, 46, 9.4, Math.PI / 2);
  hills('h3', -30, 235, 480, 90, 7, 40, 70, 4.2);
  hills('h4', -250, 40, 120, 420, 7, 45, 80, 6.1, Math.PI / 2);
  const cliffs = newObj('cliffs', 'far', -92, -80, -1);
  for (const [x, z, sx, sy, sz, seed] of [[-100, -82, 9, 34, 7, 1.7], [-84.5, -78, 8, 27, 6.5, 2.9], [-92.5, -87, 10, 42, 6, 3.6]]) {   // out of the front view (kept as approved)
    const g = blob(5);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const n = fbm(vx * 1.3 + seed, vy * 2.2 + vz - seed, 5);
      const k = 0.65 + n * 0.7;
      p.setXYZ(i, vx * k * sx, (vy * 0.5 + 0.5) * k * sy, vz * k * sz);
    }
    g.computeVertexNormals();
    add('cliff', g.translate(x, -2, z), cliffs);
  }
  const islet = newObj('islet', 'far', 58, -14, -1);
  {
    const g = blob(5);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const k = 0.7 + fbm(vx * 1.8 + 2, vz * 1.8 + vy, 5) * 0.6;
      p.setXYZ(i, vx * k * 8, Math.max(-0.2, vy) * k * 4.2, vz * k * 6.5);
    }
    g.computeVertexNormals();
    add('isletrock', g.translate(58, -0.4, -14), islet);   // its own material: the cliffs' height fade erased this low mound
    // the pavilion: a raised floor, six columns, a hip-and-ridge roof
    const py = 3.6;
    const pb = (w, h, d, x, y, z) => add('pwood', new THREE.BoxGeometry(w, h, d).translate(58 + x, py + y, -14 + z), islet);
    pb(4.6, 0.3, 3.6, 0, 0.15, 0);
    for (const x of [-1.9, 0, 1.9]) for (const z of [-1.4, 1.4]) add('pwood', new THREE.CylinderGeometry(0.09, 0.1, 2.1, 7).translate(58 + x, py + 1.35, -14 + z), islet);
    for (const z of [-1.6, 1.6]) pb(4.6, 0.05, 0.05, 0, 0.75, z);
    pb(4.2, 0.18, 3.2, 0, 2.35, 0);
    const PR = { H: 1.1, p: 1.6, L: 0.36, t0: 0.66, q: 4, base: 0.08, ridge: 0.45 };
    add('proof', roofGeometry(5.8, 4.6, PR, 36, 0.1).translate(58, py + 2.45, -14), islet);
  }
  // the waterfall: a pale gap between the cliffs (gravity: falls in still air too)
  const fallObj = newObj('waterfall', 'far', -92.4, -78.8, -1);
  const fall = new THREE.Mesh(constAttr(new THREE.PlaneGeometry(3.2, 30).translate(0, 15, 0), 'aObj', fallObj.id), fallMaterial(29));
  fall.position.set(-92.4, 1, -78.6);
  fall.rotation.y = 0.75;                                               // faces the walking area
  fallObj.y0 = 1; fallObj.y1 = 31;
  scene.add(fall);

  // ----- materials per part -----
  const M = {
    base: { base: 0.2, line: 0.9, type: 1, along: 0.6, across: 4, dry: 0.6, under: 0.4, side: 0.45, dissolve: 0.6 },
    wall: { base: 0.5, line: 0.5, type: 2, along: 0.6, across: 3, dry: 0.4, under: 0.2, dissolve: 0.45, range: [0.45, 1.4] },
    win: { base: 0.14, line: 0.5, type: 2, along: 1, across: 6, dry: 0.3, under: 0, dissolve: 0.3, range: [0.6, 1.4] },
    wood: { base: 0.8, line: 0.8, dry: 0.3, along: 0.6, across: 8, under: 0.2, dissolve: 0.4, range: [0.75, 1.25] },
    dark: { base: 0.9, line: 0.4, dry: 0.3, along: 0.8, across: 6, under: 0, dissolve: 0.3, range: [0.85, 1.2] },
    bamboo: { base: 0.8, line: 0.6, type: 0, along: 1.2, across: 7, dry: 0.5, under: 0, lost: 0.4, range: [0.55, 1.3] },   // round 2 values (the blind judge preferred them)
    node: { base: 0.98, line: 0.8, dry: 0.2, under: 0, lost: 0.3, range: [1, 1] },
    twig: { base: 0.9, line: 0.6, dry: 0.2, under: 0, lost: 0.3, range: [0.8, 1.2] },
    knot: { base: 1.0, line: 0.6, dry: 0.1, under: 0, range: [0.9, 1.1] },
    pine: { base: 0.95, line: 0.8, type: 2, along: 1.5, across: 4, cun: 0.3, dry: 0.45, under: 0, lost: 0.4, range: [0.75, 1.4] },
    peachwood: { base: 1.0, line: 0.9, type: 2, along: 1.4, across: 4, cun: 0.25, dry: 0.45, under: 0, lost: 0.3, range: [0.85, 1.4] },
    rock: { base: 0.82, cun: 0.95, post: 0.95, line: 1.0, lost: 0.1, type: 2, along: 1.8, across: 7, dry: 0.8, under: 0.6, lost: 0.3, range: [0.1, 1.85], dissolve: 0.15, yfade: [-0.3, 0.05] },   // flat ink washes, the lit side near paper, a firm outline
    isletrock: { base: 0.7, cun: 0.5, post: 0.8, line: 0.5, lost: 0.4, type: 2, along: 0.5, across: 2, dry: 0.6, under: 0.3, range: [0.3, 1.6], mist: 0.5, yfade: [-0.4, 0.6], dissolve: 0.2 },
    cliff: { base: 0.6, cun: 0.3, line: 0.15, type: 2, along: 0.1, across: 0.7, dry: 0.75, under: 0, lost: 0.7, range: [0.25, 1.5], mist: 0.8, yfade: [4, 22], dissolve: 0.35 },
    bronze: { base: 0.85, line: 0.8, dry: 0.3, under: 0.2, range: [0.6, 1.3] },
    pwood: { base: 0.85, line: 0.6, dry: 0.3, under: 0.2, range: [0.6, 1.3] },
    proof: { base: 0.6, line: 0.7, type: 3, along: 0.9, across: 5, under: 1, range: [0.4, 1.5], pool: [58, -14, 1, 0] },
    roof: { base: 0.5, line: 0.8, type: 3, along: 0.9, across: 5, dissolve: 0.25, range: [0.3, 1.6], dry: 0.65, under: 1 },
    hip: { base: 0.95, line: 0.9, dry: 0.2, under: 0, range: [0.9, 1.1] },
    spire: { base: 0.85, line: 0.8, dry: 0.3, under: 0.3, range: [0.7, 1.2] },
    stairs: { base: 0.06, line: 0.22, type: 1, along: 0.5, across: 4, dry: 0.7, under: 0.6, side: 0.42, dissolve: 0.55, lost: 0.8 },
    hill: { base: 0.34, line: 0, type: 2, along: 0.35, across: 2.2, dry: 0.8, blank: 0.85, under: 0, yfade: [0.0, 0.7], pool: [0, 0, 7.5, 0.95] },
    ground: { base: 0.3, line: 0, type: 1, along: 0.2, across: 0.9, dry: 0.55, blank: 0.72, under: 0 },   // pale washes, paper between
    k1: { base: 0.8, cun: 0.45, line: 0.15, lost: 0.7, ridge: 1, type: 2, along: 0.025, across: 0.45, dry: 0.6, under: 0, mist: 0.85, range: [0.3, 1.5], yfade: [8, 46], dissolve: 0.45 },
    k2: { base: 0.72, cun: 0.45, line: 0.15, lost: 0.7, ridge: 1, type: 2, along: 0.025, across: 0.45, dry: 0.6, under: 0, mist: 0.85, range: [0.3, 1.5], yfade: [8, 44], dissolve: 0.45 },
    h1: { base: 0.55, line: 0.4, lost: 0.5, ridge: 1, type: 2, along: 0.02, across: 0.08, dry: 0.4, under: 0, mist: 0.85, range: [0.4, 1.4], yfade: [6, 60] },
    h2: { base: 0.5, line: 0.4, lost: 0.5, ridge: 1, type: 2, along: 0.02, across: 0.08, dry: 0.4, under: 0, mist: 0.85, range: [0.4, 1.4], yfade: [4, 36] },
    h3: { base: 0.55, line: 0.4, lost: 0.5, ridge: 1, type: 2, along: 0.02, across: 0.08, dry: 0.4, under: 0, mist: 0.85, range: [0.4, 1.4], yfade: [5, 50] },
    h4: { base: 0.5, line: 0.4, lost: 0.5, ridge: 1, type: 2, along: 0.02, across: 0.08, dry: 0.4, under: 0, mist: 0.85, range: [0.4, 1.4], yfade: [5, 55] },
  };
  let id = 1;
  const meshes = {};
  for (const [key, list] of parts) {
    const mesh = new THREE.Mesh(mergeGeometries(list), inkMaterial({ ...M[key], id: id++ }));
    mesh.name = key;
    if (key === 'ground') mesh.userData.noRefl = true;
    scene.add(mesh);
    meshes[key] = mesh;
  }

  // ----- painted strokes in 3D: leaves, pine pads, blades, blossoms, petals -----
  const tex = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; return t; };
  const addQ = (Q, mat, name) => { const m = new THREE.Mesh(Q.geometry(), mat); m.name = name; m.frustumCulled = false; scene.add(m); return m; };
  addQ(leaves, leafMaterial(tex(drawLeafAtlas(77)), 0.95, 0.03), 'leaves');
  addQ(pads, leafMaterial(tex(drawWheelAtlas(78)), 0.95, 0.012), 'pinepads');
  addQ(washes, leafMaterial(tex(drawWashBlot(81)), 0.95, 0), 'groundwash');   // ink pools at trunk and rock feet stay (they ground things)
  const sTex = tex(drawStrokeAtlas(82));
  sTex.wrapT = THREE.RepeatWrapping;
  const strokeMesh = new THREE.Mesh(strokes.geometry(), strokeMaterial(sTex));
  strokeMesh.name = 'strokes'; strokeMesh.frustumCulled = false; strokeMesh.renderOrder = 1;
  scene.add(strokeMesh);
  addQ(blades, leafMaterial(tex(drawBladeAtlas(79)), 0.95, 0.015), 'blades');
  const blossom = new THREE.Points(dots.geometry(), dotMaterial());
  blossom.name = 'blossom'; blossom.frustumCulled = false;
  scene.add(blossom);

  // ----- water -----
  const waterObj = newObj('water', 'far', 40, 20, 1);
  waterObj.y0 = 0; waterObj.y1 = 1;
  const wmat = waterMaterial(30);
  const water = new THREE.Mesh(constAttr(new THREE.PlaneGeometry(420, 200).rotateX(-Math.PI / 2).translate(80, 0, 15), 'aObj', waterObj.id), wmat);
  water.name = 'water'; water.userData.noRefl = true;
  scene.add(water);

  // ----- petals afloat near the banks (they drift with the breeze and lie still in still air) -----
  {
    const fp = [], fo = [], fs = [], fr = rng(31);
    const fl = newObj('floatpetals', 'far', 5, 18, 1);
    fl.y0 = 0; fl.y1 = 0.1;
    for (let i = 0; i < 170; i++) {
      let bx, bz;
      for (let t = 0; t < 20; t++) { [bx, bz] = banks[Math.floor(fr() * banks.length)]; if (fr() < Math.exp(-Math.hypot(bx + 14, bz - 18) / 9)) break; }   // near the peach grove
      const south = bz > 20, d = 0.6 + fr() * fr() * 7;
      fp.push(bx + (south ? (fr() - 0.5) * 2 : d), 0.02, bz + (south ? d : (fr() - 0.5) * 2));
      fo.push(fl.id); fs.push(fr());
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
    g.setAttribute('aObj', new THREE.Float32BufferAttribute(fo, 1));
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(fs, 1));
    const m = new THREE.Points(g, floatMaterial());
    m.name = 'petals'; m.frustumCulled = false; m.userData.noRefl = true;
    scene.add(m);
  }

  // (the incense smoke was removed at the user's request, round 16)

  // ----- the sun: red ink, low over the far hills beyond the lake -----
  const sunObj = newObj('sun', 'far', 520, -100, -1);
  const sunDir = new THREE.Vector3(1, 0.115, -0.2).normalize();
  const sun = new THREE.Mesh(constAttr(new THREE.PlaneGeometry(1.7, 1.7), 'aObj', sunObj.id), sunMaterial(31));
  sun.position.copy(sunDir).multiplyScalar(560).add(new THREE.Vector3(0, 0, 10));
  sun.scale.setScalar(60);
  sun.name = 'sun';
  sunObj.y0 = sun.position.y - 27; sunObj.y1 = sun.position.y + 27;
  scene.add(sun);

  // ----- boats: a moored boat with a canopy and a fisherman (rocks in the breeze), a far skiff to the south -----
  const makeBoat = (name, kind, bx, bz, yaw, sc, canopy) => {
    const bo = newObj(name, kind, bx, bz, -1);
    const boat = new THREE.Group();
    boat.position.set(bx, 0.02, bz);
    boat.rotation.y = yaw;
    boat.scale.setScalar(sc);
    const hull = new THREE.BufferGeometry(), hp = [], hi = [], NU = 28, NV = 8, Lh = 5.2, Wh = 0.75, Dh = 0.45;
    for (let i = 0; i <= NU; i++) {
      const u = (i / NU) * 2 - 1, w = Wh * Math.pow(1 - u * u, 0.55), d = Dh * Math.pow(1 - u * u, 0.35), rise = 0.55 * Math.pow(Math.abs(u), 4);
      for (let j = 0; j <= NV; j++) { const v = (j / NV) * Math.PI; hp.push(u * Lh / 2, -Math.sin(v) * d + rise + 0.25, Math.cos(v) * w); }
    }
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = i * (NV + 1) + j, b = a + NV + 1; hi.push(a, b, a + 1, a + 1, b, b + 1, a, a + 1, b, a + 1, b + 1, b); }
    hull.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3));
    hull.setIndex(hi);
    hull.computeVertexNormals();
    const bm = (g, o) => { constAttr(g, 'aObj', bo.id); constAttr(g, 'aSway', 0); constAttr(g, 'aPhase', 0); grow(bo, g.clone().scale(sc, sc, sc).translate(bx, 0, bz)); const m = new THREE.Mesh(g, inkMaterial({ id: 28, ...o })); boat.add(m); return m; };
    bm(hull, { base: 0.95, line: 0.8, dry: 0.25, under: 0.3, range: [0.85, 1.25] });   // a solid black hull, as painted
    bm(new THREE.BoxGeometry(4.2, 0.05, 1.1).translate(0, 0.28, 0), { base: 0.35, line: 0.5, type: 1, dry: 0.6, range: [0.5, 1.2] });
    if (canopy) {
      for (const x of [-1.4, -0.5]) for (const z of [-0.42, 0.42]) bm(new THREE.CylinderGeometry(0.03, 0.03, 0.85, 5).translate(x, 0.72, z), { base: 0.9, line: 0.8 });
      bm(roofGeometry(1.5, 1.15, { H: 0.26, p: 1.4, L: 0.3, t0: 0.65, q: 3, base: 0.1, ridge: 0.35 }, 20, 0.04).translate(-0.95, 1.15, 0), { base: 0.75, line: 0.8, type: 1, under: 1, range: [0.5, 1.4] });
    }
    // the fisherman: seated, a wide straw hat, a long rod, the line to the water
    bm(new THREE.ConeGeometry(0.28, 0.75, 9).translate(1.3, 0.65, 0), { base: 0.75, line: 0.8, range: [0.5, 1.3] });
    bm(new THREE.SphereGeometry(0.11, 8, 6).translate(1.33, 1.1, 0), { base: 0.5, line: 0.7 });
    bm(new THREE.ConeGeometry(0.34, 0.18, 12).translate(1.33, 1.24, 0), { base: 0.6, line: 1, under: 1, range: [0.4, 1.4] });
    const rod = new THREE.CatmullRomCurve3([new THREE.Vector3(1.45, 0.85, 0.1), new THREE.Vector3(2.8, 1.9, 0.5), new THREE.Vector3(4.2, 2.3, 0.9)]);
    bm(taperTube(rod, 10, 4, (t) => 0.018 * (1 - 0.7 * t)), { base: 0.95, line: 0.8 });
    bm(taperTube(new THREE.CatmullRomCurve3([new THREE.Vector3(4.2, 2.3, 0.9), new THREE.Vector3(4.4, 1.0, 1.0), new THREE.Vector3(4.5, -0.05, 1.05)]), 8, 3, () => 0.005), { base: 0.7, line: 0.4 });
    scene.add(boat);
    return boat;
  };
  const boats = [makeBoat('boat', 'near', 19.5, 12, -0.35, 1, true), makeBoat('skiff', 'far', -13, 39, 0.6, 1.0, false)];

  // ----- cards (2D): far layer, shrubs and ground marks -----
  const cards = [];
  const card = (mat, w, h, x, z, sink, kind, name, y = null) => {
    const o = newObj(name, kind, x, z, 1);
    const g = constAttr(new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0), 'aObj', o.id);
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, (y ?? hillH(x, z)) - sink, z);
    o.y0 = m.position.y; o.y1 = m.position.y + h;
    scene.add(m);
    cards.push(m);
    return m;
  };
  const pineT = [61, 62, 63, 64].map((s) => cardMaterial(tex(drawPineCard(s)), 1, 0.95, 0.35, 1.6));   // visible sway at 30-60 m   // feet in the mist   // visible sway at 30-60 m
  const shrubT = [11, 22, 33].map((s) => cardMaterial(tex(drawShrub(s)), 1, 0.95, 0.45, 0.06));
  const markT = [41, 42, 43].map((s) => cardMaterial(tex(drawGroundMarks(s))));
  for (const m of [...shrubT, ...markT]) m.uniforms.uNearFade.value = 1;   // ground washes: shown from afar, gone close up
  const mistT = [51, 52].map((s) => cardMaterial(tex(drawMist(s)), 0, 0));
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + rnd() * 0.3, r = 4.4 + rnd() * 4.6;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    if (z > 2.4 && Math.abs(x) < 2.2) continue;
    const s = 0.55 + rnd() * 0.65;
    card(shrubT[i % 3], 4 * s, 2 * s, x, z, 0.05, 'ground', `shrub${i}`);
  }
  for (let i = 0; i < 22; i++) {
    const a = rnd() * Math.PI * 2, r = i < 6 ? 3.4 + rnd() * 1.2 : 6 + rnd() * 12;
    const x = (i < 6 ? 0 : AREA.x) + Math.sin(a) * r, z = (i < 6 ? 0 : AREA.z) + Math.cos(a) * r;
    if ((z > 2.2 && Math.abs(x) < 1.4) || !onLand(x, z)) continue;
    const s = 0.6 + rnd() * 0.7;
    card(markT[i % 3], 3 * s, 0.75 * s, x, z, 0.03, 'ground', `mark${i}`);
  }
  // the far layer, out of reach: pines and bamboo on the far banks, the hills west and north, the islet
  // the far layer, out of reach (user: no bamboo far away; pines scattered as a wood, the peach grove going on)
  const farPines = [];
  for (let i = 0; i < 18; i++) farPines.push([-80 + rnd() * 160, 114 + rnd() * 50]);         // far south bank
  for (let i = 0; i < 12; i++) farPines.push([-30 - rnd() * 60, -40 + rnd() * 30]);          // north-west
  for (let i = 0; i < 12; i++) farPines.push([-30 + rnd() * 60, -26 - rnd() * 40]);          // behind the temple
  for (let i = 0; i < 6; i++) farPines.push([-55 - rnd() * 40, 25 + rnd() * 40]);           // beyond the grove
  for (let i = 0, t = 0; i < 18 && t < 300; t++) {                                           // a middle band: no gap after the ring
    const ang = rnd() * Math.PI * 2, d = AREA.r + 14 + rnd() * 16;
    const x = AREA.x + Math.cos(ang) * d, z = AREA.z + Math.sin(ang) * d;
    if (!onLand(x - 3, z) || (x < -18 && z > -12 && z < 38)) continue;
    farPines.push([x, z]); i++;
  }
  farPines.forEach(([x, z], i) => { const s = 0.5 + rnd() * rnd() * 1.4; const m = card(pineT[i % 4], 10 * s, 10 * s * (0.8 + rnd() * 0.45), x + (rnd() - 0.5) * 6, z + (rnd() - 0.5) * 6, 0.6 * s, 'far', `farpine${i}`); if (rnd() < 0.5) m.scale.x = -1; m.rotation.z = (rnd() - 0.5) * 0.12; });
  // the grove continues west as impostors baked from real 3D trees (main.js bakes them at load), at least ~9 m past the
  // bound so the viewer can never stand close to one; each lets a few petals go in the breeze
  const impMats = [0, 1, 2, 3, 4, 5].map(() => impostorMaterial(null, 1.7));
  for (let i = 0; i < 72; i++) {                                    // a peach forest beyond the grove, several rows deep
    const x = -34 - rnd() * 72, z = -20 + rnd() * 85, s = 0.8 + rnd() * rnd() * 1.4;
    const o = newObj(`farpeach${i}`, 'far', x, z, 1);
    const g = constAttr(new THREE.PlaneGeometry(9, 9).translate(0, 4, 0), 'aObj', o.id);
    const m = new THREE.Mesh(g, impMats[i % 6]);
    m.position.set(x, -0.1, z); m.scale.set(rnd() < 0.5 ? -s : s, s * (0.85 + rnd() * 0.3), s); m.name = 'blossom';   // mirrored and stretched: no two alike                       // red ink: blossoms
    o.y0 = -0.5 * s; o.y1 = 8.5 * s;
    scene.add(m); cards.push(m);
    for (let k = 0; k < 34; k++) {                                   // petals fallen under the far trees too
      const a = rnd() * 6.28, d = Math.sqrt(rnd()) * 3.2 * s;
      flowers.add(new THREE.Vector3(x + Math.cos(a) * d, 0.03, z + Math.sin(a) * d), (0.09 + rnd() * 0.06) * s, rnd() * 6.28, new THREE.Vector3(0, 1, 0), 14 + (k & 1), 0.6 + 0.5 * rnd(), o.id, 0, k, 1);
    }
    for (let k = 0; k < 2; k++) petals.push(x + (rnd() - 0.5) * 4 * s, (3 + rnd() * 2) * s, z + (rnd() - 0.5) * 4 * s, o.id);
  }
  card(pineT[0], 7, 7, 54.5, -15.5, 0, 'far', 'isletpine0', 2.6);
  card(pineT[1], 6, 6, 62, -11, 0, 'far', 'isletpine1', 2.2);
  // mist banks laid over the far water and the waterfall's foot (they paint bare paper)
  for (const [x, z, w, h, y] of [[-46, 2, 40, 6, 0], [-62, 28, 55, 7, 0], [-78, -8, 50, 8, 0], [-58, -16, 40, 6, 0], [-95, 22, 60, 9, 0], [-90, -73, 26, 9, 0], [40, -20, 60, 8, 0], [10, 60, 90, 10, 0], [-60, 20, 50, 9, 0]]) {
    const m = card(mistT[(x + z) & 1], w, h, x, z, 0, 'far', `mist${x}`, y);
    m.userData.noRefl = true;
  }

  const pg = new THREE.BufferGeometry();
  const pp = [], pobj = [], pseed = [], prand = rng(5);
  for (let i = 0; i < petals.length; i += 4) { pp.push(petals[i], petals[i + 1], petals[i + 2]); pobj.push(petals[i + 3]); pseed.push(prand()); }
  pg.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3));
  pg.setAttribute('aObj', new THREE.Float32BufferAttribute(pobj, 1));
  pg.setAttribute('aSeed', new THREE.Float32BufferAttribute(pseed, 1));
  const petalPts = new THREE.Points(pg, petalMaterial(0));
  petalPts.name = 'petals'; petalPts.frustumCulled = false;
  scene.add(petalPts);

  // ----- creatures: geese across the sky, carp in the lake -----
  const gooseT = drawGooseAtlas();
  const gooseMats = [0, 1, 2].map((k) => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    c.getContext('2d').drawImage(gooseT, k * 256, 0, 256, 256, 0, 0, 256, 256);
    return cardMaterial(tex(c), 1, 0.3);
  });
  const geese = [];
  for (let i = 0; i < 7; i++) {
    const m = new THREE.Mesh(constAttr(new THREE.PlaneGeometry(2.6, 2.6), 'aObj', 0), gooseMats[0]);
    m.name = 'goose'; m.visible = false;
    scene.add(m);
    geese.push(m);
  }
  const fishMat = leafMaterial(tex(drawCarp(3)), 0.3, 0);
  const fish = [];
  for (const [cx, cz, rr, sp] of [[17.5, 5.5, 2.2, 0.35], [14.2, 17.0, 1.6, -0.45], [21, 10.5, 2.6, 0.28]]) {
    const g = new THREE.PlaneGeometry(0.9, 0.45).rotateX(-Math.PI / 2);
    constAttr(g, 'aObj', 0); constAttr(g, 'aTone', 1); constAttr(g, 'aSway', 0); constAttr(g, 'aPhase', 0);
    const m = new THREE.Mesh(g, fishMat);
    m.userData = { noRefl: true, cx, cz, rr, sp, a: cx };
    m.position.y = 0.03;
    scene.add(m);
    fish.push(m);
  }

  if (objects.length > OBJ_N) throw new Error(`${objects.length} objects, only ${OBJ_N} reveal slots`);
  const fTex = tex(drawFlowerAtlas(91));
  const flowerMesh = new THREE.Mesh(flowers.geometry(), flowerMaterial(fTex));
  flowerMesh.name = 'blossom'; flowerMesh.frustumCulled = false; flowerMesh.renderOrder = 2;   // after the branch strokes
  scene.add(flowerMesh);
  return { limbStats: groveOcc.stats, impMats, scene, cards, colliders, meshes, sun, boats, geese, gooseMats, fish, water, wmat, temple: { half: 2.35 } };
}

/**
 * Bake far peach trees from real ones: four 3D trees (the same strokes and blossom dots as the near grove) are rendered
 * once, flat-on, into textures that the far cards show. R = black ink, B = red ink; the card takes coverage from the ink.
 */
export function bakePeachImpostors(renderer, mats) {
  const keep = { cam: shared.uCam.value.clone(), px: shared.uPxScale.value, wind: shared.uWind.value };
  const cam = new THREE.OrthographicCamera(-4.5, 4.5, 8.5, -0.5, 0.1, 40);
  cam.position.set(0, 0, 14); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();   // the frustum's bounds are camera-relative: at y = 0 they span the tree from its foot
  shared.uCam.value.copy(cam.position);
  shared.uPxScale.value = (1024 / 9) * 14;                           // so points get their metre size in this orthographic view
  const keepVp = shared.uViewport.value.clone(); shared.uViewport.value.set(1024, 1024);
  shared.uWind.value = 0; shared.uMistOn.value = 0;
  setObj(0, 1, -100, 1000, 1); flushObj();                           // the baked trees use slot 0 (always painted)
  const sTex = new THREE.CanvasTexture(drawStrokeAtlas(82)); sTex.colorSpace = THREE.NoColorSpace; sTex.wrapT = THREE.RepeatWrapping;
  const fTexB = new THREE.CanvasTexture(drawFlowerAtlas(91)); fTexB.colorSpace = THREE.NoColorSpace;
  mats.forEach((mat, k) => {
    const sc = new THREE.Scene(), S = new StrokeBuf(), D = new DotBuf(), F = new FlowerBuf();
    peach(0, 0, 0, 4100 + k * 57, S, D, [], 0, 1.05, F, false);
    const a = new THREE.Mesh(S.geometry(), strokeMaterial(sTex)), b = new THREE.Points(D.geometry(), dotMaterial()), f = new THREE.Mesh(F.geometry(), flowerMaterial(fTexB));
    a.frustumCulled = b.frustumCulled = f.frustumCulled = false;
    a.renderOrder = 1; f.renderOrder = 2;
    sc.add(a, b, f);
    const rt = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: true });
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(sc, cam);
    mat.uniforms.map.value = rt.texture;
    a.geometry.dispose(); b.geometry.dispose(); f.geometry.dispose();
  });
  renderer.setRenderTarget(null);
  shared.uViewport.value.copy(keepVp);
  shared.uCam.value.copy(keep.cam); shared.uPxScale.value = keep.px; shared.uWind.value = keep.wind; shared.uMistOn.value = 1;
}
