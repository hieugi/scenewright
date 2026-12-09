// mobile.js — geometry of the baby mobile (pale-oak bars, felt planets and moon with running-stitch seams, painted
// wooden stars, cotton strings with beads and wraps) and its pose at time t. Sizes in metres; the timing in motion.js depends on them.
//
// The scene graph is flat on purpose: groups `bars`, `pieces`, `strings`, `hook` hold objects whose matrices are
// written directly from the closed-form motion (no nested transforms to reverse-engineer), so a check can read any
// piece's real placement and recover its swing angle.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BARS, PIECES, CEILING_Y, BAR_R, BEAD_R, barPivots, pieceSwing, pieceYaw, barTwist, introLift, introLength, introYaw } from './motion.js';
import { rng } from './materials.js';

// Hand stitching: fewer, thicker stitches than a printed dash, lengths jittered about 15 %, off-white cotton whose
// brightness varies a little from stitch to stitch.
const STITCH_LEN = 0.0072, STITCH_GAP = 0.0056, THREAD_R = 0.00145, STRING_R = 0.00097; // cotton string 2 mm
const THREAD = '#F1E4CC', THREAD_ON_CREAM = '#ECDFC4', EYE_THREAD = '#7C5F7E'; // tone-on-tone cream on cream felt

// ---------------------------------------------------------------------------------------------------------------
// Small geometry helpers
// ---------------------------------------------------------------------------------------------------------------

/** Average normals of vertices that share a position (sphere UV seam), so displaced spheres show no crease. */
function weldNormals(geo) {
  const pos = geo.attributes.position, nor = geo.attributes.normal, map = new Map();
  for (let i = 0; i < pos.count; i++) {
    const k = `${pos.getX(i).toFixed(5)},${pos.getY(i).toFixed(5)},${pos.getZ(i).toFixed(5)}`;
    (map.get(k) || map.set(k, []).get(k)).push(i);
  }
  const n = new THREE.Vector3();
  for (const ids of map.values()) {
    if (ids.length < 2) continue;
    n.set(0, 0, 0);
    for (const i of ids) n.x += nor.getX(i), n.y += nor.getY(i), n.z += nor.getZ(i);
    n.normalize();
    for (const i of ids) nor.setXYZ(i, n.x, n.y, n.z);
  }
  nor.needsUpdate = true;
  return geo;
}

/** Smooth seeded 3D field from a few sines (lumps of the stuffing). Range about [-1, 1]. */
function lumpField(seed) {
  const r = rng(seed), waves = Array.from({ length: 5 }, () => ({
    d: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(1.6 + r() * 2.2), ph: r() * 6.283,
  }));
  return (p) => waves.reduce((s, w) => s + Math.sin(w.d.dot(p) + w.ph), 0) / waves.length;
}

/** One stitch: a short thread lying along `tangent`, centred at `pos`, coloured with vertex colours. */
const stitchBase = new THREE.CylinderGeometry(THREAD_R, THREAD_R, STITCH_LEN, 5, 1);
function stitch(pos, tangent, color, len = 1, thick = 1) {
  const g = stitchBase.clone(); g.scale(thick, len, thick);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent.clone().normalize()));
  g.translate(pos.x, pos.y, pos.z);
  const c = new THREE.Color(color), col = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < col.length; i += 3) col[i] = c.r, col[i + 1] = c.g, col[i + 2] = c.b;
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Running stitches along a closed or open polyline of points (Vector3), evenly spaced by arc length. */
function runningStitch(points, color, closed = true, out = [], { thick = 1, seed = 1, normalAt = null } = {}) {
  const pts = closed ? [...points, points[0]] : points, segs = [], r = rng(seed), base = new THREE.Color(color), c = new THREE.Color();
  let total = 0;
  for (let i = 1; i < pts.length; i++) { const l = pts[i].distanceTo(pts[i - 1]); segs.push(l); total += l; }
  const pitch = STITCH_LEN + STITCH_GAP, n = Math.max(1, Math.floor(total / pitch));
  const at = (s) => { // point and tangent at arc length s
    let i = 0; while (i < segs.length - 1 && s > segs[i]) { s -= segs[i]; i++; }
    const a = pts[i], b = pts[i + 1], u = segs[i] ? Math.min(1, s / segs[i]) : 0;
    return [a.clone().lerp(b, u), b.clone().sub(a)];
  };
  for (let k = 0; k < n; k++) {
    const [p, tg] = at((k + 0.5 + (r() - 0.5) * 0.12) * (total / n));
    if (normalAt) { // hand-sewn: a little sideways wander and twist, and the thread pulled slightly into the felt
      const nrm = normalAt(p), side = tg.clone().normalize().cross(nrm).normalize();
      p.addScaledVector(side, (r() - 0.5) * 0.0011).addScaledVector(nrm, -THREAD_R * 0.25);
      tg.normalize().addScaledVector(side, (r() - 0.5) * 0.16);
    }
    c.copy(base).multiplyScalar(0.93 + r() * 0.1);
    out.push(stitch(p, tg, c, 0.85 + r() * 0.3, thick));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------------------------------------------

function smoothstepJs(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

/** Stuffed felt ball sewn from panels: pinched along each seam, slightly lumpy, with running stitches on the seams. */
function planet(p, seed) {
  const r = p.r, seamN = {
    1: [new THREE.Vector3(0.28, 1, 0.12).normalize()],
    2: [new THREE.Vector3(1, 0.1, 0).normalize(), new THREE.Vector3(0, 0.1, 1).normalize()],
    3: [0, 1, 2].map((k) => new THREE.Vector3(Math.cos((k * Math.PI) / 3), 0.05, Math.sin((k * Math.PI) / 3)).normalize()),
  }[p.seams || 1];
  // Sewn panels: a shallow groove (1.8 % of the radius) right on each seam, wide enough for the mesh to resolve it, and
  // each panel puffed up away from its seams (stuffing pushes the felt out between the seams). The deepest seam wins
  // (max, not sum), so where several seams meet at a pole there is no pit (the old summed pinch dented the lilac ball).
  const lump = lumpField(seed), dir = new THREE.Vector3();
  const radiusAt = (d) => {
    let groove = 0, near = 1;
    for (const n of seamN) { const a = Math.abs(d.dot(n)), x = a / 0.06; groove = Math.max(groove, Math.exp(-x * x)); near = Math.min(near, a); }
    const puff = 1 - Math.exp(-((near / 0.32) ** 2));
    return r * (0.985 - 0.018 * groove + 0.022 * puff + 0.012 * lump(d));
  };
  const body = new THREE.SphereGeometry(r, 88, 60), pos = body.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    dir.fromBufferAttribute(pos, i).normalize();
    pos.setXYZ(i, ...dir.clone().multiplyScalar(radiusAt(dir)).toArray());
  }
  body.computeVertexNormals(); weldNormals(body);
  const shell = body.clone(), sp = shell.attributes.position, sn = shell.attributes.normal;
  for (let i = 0; i < sp.count; i++) sp.setXYZ(i, sp.getX(i) + sn.getX(i) * 0.0022, sp.getY(i) + sn.getY(i) * 0.0022, sp.getZ(i) + sn.getZ(i) * 0.0022);
  const stitches = [];
  for (const n of seamN) {
    const u = new THREE.Vector3(0, 1, 0).cross(n); if (u.lengthSq() < 1e-4) u.set(1, 0, 0); u.normalize();
    const v = n.clone().cross(u).normalize(), ring = [];
    for (let k = 0; k < 160; k++) {
      const a = (k / 160) * Math.PI * 2; dir.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
      ring.push(dir.clone().multiplyScalar(radiusAt(dir) + THREAD_R * 0.35));
    }
    runningStitch(ring, THREAD, true, stitches, { seed: seed + stitches.length, normalAt: (q) => q.clone().normalize() });
  }
  let ringGeo = null;
  if (p.ring) { // flat felt ring around the planet, tilted, a running stitch along its outer edge on both faces
    const R = r * 1.55, tube = r * 0.2, flat = 0.32, tilt = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.42, 0, 0.22));
    ringGeo = new THREE.TorusGeometry(R, tube, 12, 96); ringGeo.rotateX(Math.PI / 2); ringGeo.scale(1, flat, 1);
    { // torus v runs round the thin tube: squeeze it so the fibre map has the same scale as along the ring (else the
      // bump is ten times denser there and the cream felt shades brown)
      const uv = ringGeo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * 0.12);
    }
    { // vertex colour: the ring's inner rim a little darker (it faces the ball and gets less light)
      const rp = ringGeo.attributes.position, col = new Float32Array(rp.count * 3);
      for (let i = 0; i < rp.count; i++) { const rho = Math.hypot(rp.getX(i), rp.getZ(i)), k = 1 - 0.2 * smoothstepJs(R + tube * 0.1, R - tube, rho); col.set([k, k, k], i * 3); }
      ringGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    ringGeo.applyMatrix4(tilt);
    for (const side of [1]) { // one fine row on the top face: thick thread on a 4 mm-thin ring covered it and read brown
      const pts = [], e = 0.6, h = tube * flat * Math.sqrt(1 - e * e);
      for (let k = 0; k < 220; k++) { const a = (k / 220) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * (R + tube * e), side * (h + THREAD_R * 0.3), Math.sin(a) * (R + tube * e)).applyMatrix4(tilt)); }
      const up = new THREE.Vector3(0, side, 0).transformDirection(tilt);
      runningStitch(pts, '#F4E8D0', true, stitches, { seed: seed + 7 + side, normalAt: () => up, thick: 0.6 });
    }
    { // contact shade on the ball: a soft darker band just under the ring's plane (the ring shades the felt there)
      const n = new THREE.Vector3(0, 1, 0).transformDirection(tilt), bp = body.attributes.position, col = new Float32Array(bp.count * 3), q = new THREE.Vector3();
      for (let i = 0; i < bp.count; i++) {
        q.fromBufferAttribute(bp, i); const y = q.dot(n) / r, k = 1 - 0.22 * Math.exp(-(((y + 0.07) / 0.09) ** 2));
        col.set([k, k, k], i * 3);
      }
      body.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
  }
  return { body, shell, stitches: mergeGeometries(stitches), ringGeo, attachUp: radiusAt(new THREE.Vector3(0, 1, 0)) * 0.97 };
}

/**
 * Stuffed felt crescent, built as a pillow: along the crescent (s from horn to horn) the cross-section is a
 * superellipse between the inner and the outer arc, so the faces are full and soft and the edge rolls round instead of
 * a bevelled slab with a wall. A running stitch 3.5 mm inside the outline on both faces, a closed stitched eye.
 * Hung from the top of its back with the area centroid straight below the knot (a real crescent tilts to do that).
 */
function moon(p) {
  const R = p.r, c2 = new THREE.Vector2(R * 0.48, R * 0.1), R2 = R * 0.84, d = c2.length(), phi0 = Math.atan2(c2.y, c2.x);
  const alpha = Math.acos((R * R + d * d - R2 * R2) / (2 * R * d));
  const P1 = new THREE.Vector2(Math.cos(phi0 + alpha), Math.sin(phi0 + alpha)).multiplyScalar(R);
  const P2 = new THREE.Vector2(Math.cos(phi0 - alpha), Math.sin(phi0 - alpha)).multiplyScalar(R);
  const th1 = Math.atan2(P1.y - c2.y, P1.x - c2.x); let th2 = Math.atan2(P2.y - c2.y, P2.x - c2.x); while (th2 < th1) th2 += Math.PI * 2;
  const outerAt = (s) => { const a = phi0 + alpha + s * (Math.PI * 2 - 2 * alpha); return new THREE.Vector2(Math.cos(a) * R, Math.sin(a) * R); };
  const innerAt = (s) => { const a = th1 + s * (th2 - th1); return new THREE.Vector2(c2.x + Math.cos(a) * R2, c2.y + Math.sin(a) * R2); };
  const H = 0.034 * (R / 0.085), E = 1; // full thickness at the widest part; superellipse exponent (1 = a round stuffed tube, < 1 = flatter faces)
  const thick = (w) => Math.min(H, 0.9 * w);
  // area centroid and the hanging rotation
  const poly = [];
  for (let k = 0; k <= 120; k++) poly.push(outerAt(k / 120));
  for (let k = 119; k >= 1; k--) poly.push(innerAt(k / 120));
  let A = 0, cx = 0, cy = 0;
  for (let k = 0; k < poly.length; k++) { const q = poly[k], n = poly[(k + 1) % poly.length], c = q.x * n.y - n.x * q.y; A += c; cx += (q.x + n.x) * c; cy += (q.y + n.y) * c; }
  const cen = new THREE.Vector2(cx / (3 * A), cy / (3 * A)), top = new THREE.Vector2(0, R);
  const ang = Math.atan2(top.x - cen.x, top.y - cen.y);
  const rot = (x, y) => new THREE.Vector2(x, y).sub(cen).rotateAround(new THREE.Vector2(), ang);
  // pillow surface
  const NS = 110, NP = 40, pos = [], uv = [], idx = [];
  const sAt = (i) => (1 - Math.cos((Math.PI * i) / NS)) / 2; // denser near the horns
  const section = (s, phi) => {
    const O = outerAt(s), I = innerAt(s), w = O.distanceTo(I), h = thick(w), c = Math.cos(phi), sn = Math.sin(phi);
    const q = (1 - Math.sign(c) * Math.abs(c) ** E) / 2, z = (h / 2) * Math.sign(sn) * Math.abs(sn) ** E;
    return [I.x + (O.x - I.x) * q, I.y + (O.y - I.y) * q, z];
  };
  for (let i = 0; i <= NS; i++) for (let j = 0; j < NP; j++) {
    const [x, y, z] = section(sAt(i), (j / NP) * Math.PI * 2), r2 = rot(x, y);
    pos.push(r2.x, r2.y, z); uv.push(x * 7, y * 7 + z * 3);
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NP; j++) {
    const a = i * NP + j, b = i * NP + ((j + 1) % NP), c = (i + 1) * NP + j, e = (i + 1) * NP + ((j + 1) % NP);
    idx.push(a, c, b, b, c, e);
  }
  let body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); body.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  body.setIndex(idx); body.computeVertexNormals();
  { // outward test at the middle of the outer edge (phi = pi): flip the winding if the normals point in
    const k = (NS / 2) * NP + NP / 2, nor = body.attributes.normal, O = outerAt(0.5), I = innerAt(0.5);
    const out = rot(O.x, O.y).sub(rot(I.x, I.y));
    if (nor.getX(k) * out.x + nor.getY(k) * out.y < 0) {
      for (let t = 0; t < idx.length; t += 3) { const tmp = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = tmp; }
      body.setIndex(idx); body.computeVertexNormals();
    }
  }
  { // the horn tips are single points: give them the direction of the horn
    const nor = body.attributes.normal, P = body.attributes.position, v = new THREE.Vector3(), w = new THREE.Vector3();
    for (const [i, i2] of [[0, 3], [NS, NS - 3]]) {
      v.fromBufferAttribute(P, i * NP); w.fromBufferAttribute(P, i2 * NP); v.sub(w).normalize();
      for (let j = 0; j < NP; j++) nor.setXYZ(i * NP + j, v.x, v.y, v.z);
    }
  }
  const shell = body.clone(), sp = shell.attributes.position, sn = shell.attributes.normal;
  for (let i = 0; i < sp.count; i++) sp.setXYZ(i, sp.getX(i) + sn.getX(i) * 0.002, sp.getY(i) + sn.getY(i) * 0.002, sp.getZ(i) + sn.getZ(i) * 0.002);
  // face height under any in-plane point of the section at s, fraction q from the inner arc (for the stitches)
  const faceZ = (s, q) => { const w = outerAt(s).distanceTo(innerAt(s)), u = 1 - 2 * q, c = Math.sign(u) * Math.abs(u) ** (1 / E); return (thick(w) / 2) * Math.sqrt(Math.max(0, 1 - c * c)) ** E; };
  const inPlane = (s, q) => { const O = outerAt(s), I = innerAt(s); return [I.x + (O.x - I.x) * q, I.y + (O.y - I.y) * q]; };
  const stitches = [], D = 0.0036, ss = [];
  for (let k = 0; k <= 160; k++) { const s = k / 160; if (outerAt(s).distanceTo(innerAt(s)) > 2.8 * D) ss.push(s); }
  for (const side of [1, -1]) {
    const loop = [];
    const add = (s, q) => { const [x, y] = inPlane(s, q), r2 = rot(x, y); loop.push(new THREE.Vector3(r2.x, r2.y, side * (faceZ(s, q) + THREAD_R * 0.3))); };
    for (const s of ss) add(s, 1 - D / outerAt(s).distanceTo(innerAt(s)));
    for (const s of [...ss].reverse()) add(s, D / outerAt(s).distanceTo(innerAt(s)));
    runningStitch(loop, THREAD_ON_CREAM, true, stitches, { seed: side > 0 ? 31 : 37, normalAt: () => new THREE.Vector3(0, 0, side) });
    // closed sleepy eye: a downward arc of four longer stitches, on the thick part of the crescent
    const eye = [], ec = inPlane(0.5, 0.52);
    for (let k = 0; k <= 16; k++) {
      const a = Math.PI * (1.12 + 0.76 * (k / 16)), x = ec[0] + 0.03 * R + Math.cos(a) * R * 0.19 * side, y = ec[1] + R * 0.08 + Math.sin(a) * R * 0.12;
      const r2 = rot(x, y); eye.push(new THREE.Vector3(r2.x, r2.y, side * (faceZ(0.5, 0.52) + THREAD_R * 0.6)));
    }
    runningStitch(eye, EYE_THREAD, false, stitches, { thick: 1.35, seed: side > 0 ? 41 : 43 });
  }
  return { body, shell, stitches: mergeGeometries(stitches), attachUp: rot(top.x, top.y).length() };
}

/** Painted wooden star: extruded with a small rounded edge. Group 0 = faces (paint), group 1 = edges (grain shows). */
function star(p) {
  const R = p.r, Ri = R * 0.47, pts = [];
  for (let k = 0; k < 10; k++) { const a = Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? Ri : R; pts.push(new THREE.Vector2(Math.cos(a) * rr, Math.sin(a) * rr)); }
  // a chunky toy star: total thickness 28 % of the radius, with a rounded 3-segment bevel so the edge catches light
  const bevel = 0.065 * R, depth = 0.28 * R - 2 * bevel;
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.75, bevelSegments: 3, steps: 1 });
  g.translate(0, 0, -depth / 2);
  return { body: g, attachUp: R + bevel * 0.5 };
}

// ---------------------------------------------------------------------------------------------------------------
// Mobile
// ---------------------------------------------------------------------------------------------------------------

export function buildMobile(mats) {
  const root = new THREE.Group(); root.name = 'mobile';
  const bars = new THREE.Group(); bars.name = 'bars';
  const pieces = new THREE.Group(); pieces.name = 'pieces';
  const strings = new THREE.Group(); strings.name = 'strings';
  const hook = new THREE.Group(); hook.name = 'hook';
  root.add(hook, bars, pieces, strings);
  const geos = [];
  const keep = (g) => (geos.push(g), g);

  // bars: oak dowels with a bead at each end, merged per bar (the rod's middle is the bar's local origin)
  const barMesh = {};
  for (const b of BARS) {
    const rod = new THREE.CylinderGeometry(BAR_R, BAR_R, b.half * 2, 16, 1); rod.rotateZ(Math.PI / 2);
    const beads = [-1, 1].map((s) => { const s2 = new THREE.SphereGeometry(BEAD_R, 16, 12); s2.translate(s * b.half, 0, 0); return s2; });
    const m = new THREE.Mesh(keep(mergeGeometries([rod, ...beads])), mats.wood);
    m.name = b.name; m.matrixAutoUpdate = false; m.userData.bar = b; bars.add(m); barMesh[b.id] = m;
  }

  // hardware: a wooden bead knotted on every string end, and a cotton wrap where a string ties round a bar (two
  // instanced draws). The top string runs up out of the frame to the ceiling, so there is no hook floating in the sky.
  const N_KNOT = PIECES.length + BARS.length, N_WRAP = PIECES.length + 2 * BARS.length - 1;
  const knotGeo = keep(new THREE.SphereGeometry(1, 12, 8)), wrapGeo = keep(new THREE.SphereGeometry(1, 12, 8));
  const knots = new THREE.InstancedMesh(knotGeo, mats.wood, N_KNOT); knots.name = 'string-beads';
  const wraps = new THREE.InstancedMesh(wrapGeo, mats.string, N_WRAP); wraps.name = 'string-wraps';
  for (const m of [knots, wraps]) { m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); }
  hook.name = 'hardware'; hook.add(knots, wraps);

  // pieces
  const pieceObj = [];
  PIECES.forEach((p, i) => {
    const g = new THREE.Group(); g.name = p.name; g.matrixAutoUpdate = false; g.userData.piece = p;
    let attachUp = p.r, bound = p.r;
    if (p.kind === 'planet' || p.kind === 'moon') {
      const parts = p.kind === 'planet' ? planet(p, 100 + i * 17) : moon(p);
      const body = new THREE.Mesh(keep(parts.body), mats.felts[p.felt]); body.name = `${p.name}-felt`;
      const shell = new THREE.Mesh(keep(parts.shell), mats.fuzzes[p.felt]); shell.name = `${p.name}-fuzz`; shell.renderOrder = 2;
      const st = new THREE.Mesh(keep(parts.stitches), mats.thread); st.name = `${p.name}-stitches`;
      g.add(body, shell, st);
      if (parts.ringGeo) {
        mats.felts[p.felt].vertexColors = true; mats.felts[p.ring].vertexColors = true; // contact shade and inner rim
        const rg = new THREE.Mesh(keep(parts.ringGeo), mats.felts[p.ring]); rg.name = `${p.name}-ring`; g.add(rg); bound = p.r * 1.75;
      }
      attachUp = parts.attachUp;
    } else {
      const parts = star(p);
      const m = new THREE.Mesh(keep(parts.body), [mats.starFace, mats.starSide]); m.name = `${p.name}-wood`;
      g.add(m); attachUp = parts.attachUp;
    }
    pieces.add(g);
    pieceObj.push({ p, g, attachUp, bound, centre: new THREE.Vector3(), attach: new THREE.Vector3(), top: new THREE.Vector3() });
  });

  // strings: one merged, dynamic mesh (6-sided tubes) rewritten each pose
  const SIDES = 6, nStr = 3 + PIECES.length;
  const sPos = new Float32Array(nStr * SIDES * 2 * 3), sNor = new Float32Array(sPos.length), idx = [];
  for (let s = 0; s < nStr; s++) for (let k = 0; k < SIDES; k++) {
    const a = s * SIDES * 2 + k * 2, b = s * SIDES * 2 + ((k + 1) % SIDES) * 2;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const sGeo = keep(new THREE.BufferGeometry());
  sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3).setUsage(THREE.DynamicDrawUsage));
  sGeo.setAttribute('normal', new THREE.BufferAttribute(sNor, 3).setUsage(THREE.DynamicDrawUsage));
  sGeo.setIndex(idx);
  sGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -0.2, 0), 2);
  const stringMesh = new THREE.Mesh(sGeo, mats.string); stringMesh.name = 'strings-cotton'; stringMesh.frustumCulled = false;
  strings.add(stringMesh);

  const tmpA = new THREE.Vector3(), tmpU = new THREE.Vector3(), tmpV = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const stringEnds = Array.from({ length: nStr }, () => [new THREE.Vector3(), new THREE.Vector3()]); // for the wall shadow
  function writeString(s, p0, p1) {
    stringEnds[s][0].copy(p0); stringEnds[s][1].copy(p1);
    const d = tmpA.copy(p1).sub(p0);
    const len = d.length(); if (len < 1e-6) { sPos.fill(0, s * SIDES * 6, (s + 1) * SIDES * 6); return; }
    d.divideScalar(len);
    tmpU.copy(Math.abs(d.y) < 0.9 ? up : new THREE.Vector3(1, 0, 0)).cross(d).normalize(); tmpV.copy(d).cross(tmpU);
    for (let k = 0; k < SIDES; k++) {
      const a = (k / SIDES) * Math.PI * 2, nx = tmpU.x * Math.cos(a) + tmpV.x * Math.sin(a), ny = tmpU.y * Math.cos(a) + tmpV.y * Math.sin(a), nz = tmpU.z * Math.cos(a) + tmpV.z * Math.sin(a);
      const o = (s * SIDES * 2 + k * 2) * 3;
      sPos[o] = p0.x + nx * STRING_R; sPos[o + 1] = p0.y + ny * STRING_R; sPos[o + 2] = p0.z + nz * STRING_R;
      sPos[o + 3] = p1.x + nx * STRING_R; sPos[o + 4] = p1.y + ny * STRING_R; sPos[o + 5] = p1.z + nz * STRING_R;
      sNor[o] = sNor[o + 3] = nx; sNor[o + 1] = sNor[o + 4] = ny; sNor[o + 2] = sNor[o + 5] = nz;
    }
  }

  const barWorld = {}, barYaw = {};
  BARS.forEach((b) => { barWorld[b.id] = new THREE.Matrix4(); barYaw[b.id] = 0; });
  const M1 = new THREE.Matrix4(), M2 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'ZXY');
  const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), down = new THREE.Vector3();

  /**
   * Pose at scene time t. `gust` = per-piece extra sideways angle (rad) or null. `intro` = { on, lift }: the entrance
   * of motion.js (lowered from `lift` m above, pieces dropping on their strings), or null for the rest motion only.
   * Writes every matrix and the strings. Returns per-piece { side, depth } actually applied.
   */
  const S1 = new THREE.Matrix4(), KQ = new THREE.Quaternion(), KS = new THREE.Vector3(), KP = new THREE.Vector3();
  let nKnot = 0, nWrap = 0;
  /** Wrap of string round bar `id` at its local x (a squashed sphere just fatter than the dowel). */
  const wrapAt = (id, x) => {
    M1.makeTranslation(x, 0, 0).multiply(S1.makeScale(0.0034, BAR_R * 1.32, BAR_R * 1.32));
    wraps.setMatrixAt(nWrap++, M2.copy(barWorld[id]).multiply(M1));
  };
  /** Bead on a string at point `p` (r in m). */
  const knotAt = (p, r) => { knots.setMatrixAt(nKnot++, M1.compose(p, KQ, KS.set(r, r * 0.85, r))); };

  function pose(t, props, gust = null, count = PIECES.length, intro = null) {
    const piv = barPivots(count).pivot, tau = intro && intro.on ? t : Infinity;
    const lift = introLift(tau, intro ? intro.lift : 0);
    for (const b of BARS) {
      const tw = barTwist(b, t, props);
      if (!b.parent) { barWorld[b.id].makeTranslation(0, lift, 0).multiply(M2.makeRotationY(tw)); barYaw[b.id] = tw; } else {
        barWorld[b.id].copy(barWorld[b.parent]).multiply(M1.makeTranslation(b.at, -b.hang, 0)).multiply(M2.makeRotationY(tw));
        barYaw[b.id] = barYaw[b.parent] + tw;
      }
      barWorld[b.id].multiply(M1.makeTranslation(-piv[b.id], 0, 0)); // the bar hangs from its balance point
      barMesh[b.id].matrix.copy(barWorld[b.id]);
    }
    let s = 0; nKnot = 0; nWrap = 0;
    writeString(s++, v0.set(0, Math.max(CEILING_Y, lift + 1), 0), v1.set(piv.top, BAR_R, 0).applyMatrix4(barWorld.top));
    wrapAt('top', piv.top);
    for (const b of BARS) if (b.parent) {
      v0.set(b.at, -BAR_R, 0).applyMatrix4(barWorld[b.parent]); v1.set(piv[b.id], BAR_R, 0).applyMatrix4(barWorld[b.id]);
      writeString(s++, v0, v1);
      wrapAt(b.parent, b.at); wrapAt(b.id, piv[b.id]);
      knotAt(KP.copy(v1).lerp(v0, 0.045 / Math.max(0.05, v0.distanceTo(v1))), 0.0052);
    }
    const applied = [];
    for (const o of pieceObj) {
      const { p, g } = o, on = p.index < count;
      g.visible = on;
      const sw = pieceSwing(p, t, props), side = sw.side + (gust ? gust[p.index] : 0), depth = sw.depth;
      applied.push({ side, depth });
      o.attach.set(p.at, -BAR_R * 1.1, 0).applyMatrix4(barWorld[p.bar]);
      Q.setFromEuler(E.set(depth, 0, side, 'ZXY'));
      const len = introLength(p, tau); // the string's length changes during the entrance, never its angle
      down.set(0, -len, 0).applyQuaternion(Q); o.centre.copy(o.attach).add(down);
      down.set(0, -(len - o.attachUp), 0).applyQuaternion(Q); o.top.copy(o.attach).add(down);
      M1.makeRotationFromQuaternion(Q).multiply(M2.makeRotationY(barYaw[p.bar] + pieceYaw(p, t, props) + introYaw(p, tau)));
      M1.setPosition(o.centre); g.matrix.copy(M1);
      if (on) {
        writeString(s++, o.attach, o.top);
        wrapAt(p.bar, p.at);
        knotAt(KP.copy(o.top).lerp(o.attach, 0.007 / Math.max(0.01, o.top.distanceTo(o.attach))), p.kind === 'star' ? 0.0042 : 0.0048);
      } else writeString(s++, o.attach, o.attach);
    }
    knotAt(KP.set(0, 0.05 + lift, 0), 0.0055); // on the top string, a hand above the bar
    knots.count = nKnot; wraps.count = nWrap;
    knots.instanceMatrix.needsUpdate = true; wraps.instanceMatrix.needsUpdate = true;
    sGeo.attributes.position.needsUpdate = true; sGeo.attributes.normal.needsUpdate = true;
    root.updateMatrixWorld(true);
    return applied;
  }

  return { root, bars, pieces, strings, hook, pieceObj, barMesh, barWorld, stringEnds, pose, dispose() { for (const g of geos) g.dispose(); stitchBase.dispose(); } };
}

/** Points that bound the mobile under any turn of its bars (rings round the main axis), for framing the camera. */
export function boundRings(count, swingAllow = 0.16) {
  const piv = barPivots(count).pivot, top = BARS[0];
  const rings = [{ rho: 0.012, y: 0.07 }, { rho: top.half + Math.abs(piv.top) + BEAD_R, y: 0 }];
  const axis = {}; // distance of each bar's hanging point from the main axis, and its y
  axis.top = { rho: 0, y: 0 };
  for (const b of BARS) if (b.parent) {
    axis[b.id] = { rho: Math.abs(b.at - piv[b.parent]), y: -b.hang };
    rings.push({ rho: axis[b.id].rho + b.half + Math.abs(piv[b.id]) + BEAD_R, y: -b.hang });
  }
  for (const p of PIECES.slice(0, count)) {
    const ax = axis[p.bar], bound = p.ring ? p.r * 1.75 : p.r, rho = ax.rho + Math.abs(p.at - piv[p.bar]) + bound + p.L * Math.sin(swingAllow);
    rings.push({ rho, y: ax.y - p.L + bound }, { rho, y: ax.y - p.L - bound });
  }
  return rings;
}
