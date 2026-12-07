// Creekside Forge: layout (pure data, no THREE, runs in Node too). Built once before any module; nobody changes it.
// Owner: foundation. Contract: SCENE-BRIEF.md §3b.
//
// World frame: metres, y up. The shed stands at the origin with its OPEN FRONT facing +z, towards the creek.
// The creek meanders along x (about 52 m of centreline), its near (shed-side) bank at z ≈ 6.8 in front of the shed.
// Water flows towards -x (upstream is +x); the trough's flume comes from higher ground upstream (+x).
// Big structure is fixed (views and checks stay valid for any seed); the seed only scatters reeds, trees and small jitter.
//
// Conventions for builders:
// - `rot` is a rotation about +y (three.js object.rotation.y). For long objects the local +x axis is the length.
// - A prop's `y` is its CONTACT height: the height of the surface it rests on (bottom contact) or the rack top (hang).
//   `__check()` compares the claimed object's world bounding box against it (floatingProps, 1 cm tolerance).
// - creek.nearest(x, z).side < 0 on the near (shed) bank, > 0 on the far bank; `d` is the signed distance from the
//   centreline, `edge` = |d| - width/2 (negative inside the water).

export function hashSeed(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return (h >>> 0) || 1;
}
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Independent seeded stream: same (seed, name) → same sequence, whatever other streams did. */
export const streamOf = (seed, name) => mulberry32(hashSeed(`${seed}::${name}`));

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// fixed value noise for the ground (not seeded: the terrain shape is part of the fixed structure)
function vhash(ix, iz) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = vhash(ix, iz), b = vhash(ix + 1, iz), c = vhash(ix, iz + 1), d = vhash(ix + 1, iz + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz) * 2 - 1;
}
const fbm2 = (x, z) => vnoise(x, z) * 0.6 + vnoise(x * 2.03 + 5.1, z * 2.03 - 3.7) * 0.28 + vnoise(x * 4.1 - 7.3, z * 4.1 + 1.9) * 0.12;

// ---------------------------------------------------------------------------------------------------------------
// creek
// ---------------------------------------------------------------------------------------------------------------
function buildCreek() {
  const waterY = -0.35;
  const X0 = -40, X1 = 40, DX = 0.5;
  const zc = (x) => 8 + 1.5 * (Math.sin(0.13 * x + 0.7) - Math.sin(0.7)) + 0.6 * (Math.sin(0.29 * x + 2.1) - Math.sin(2.1));
  const P = [], U = [];
  let u = 0;
  for (let x = X0; x <= X1 + 1e-9; x += DX) {
    const p = [x, zc(x)];
    if (P.length) u += Math.hypot(p[0] - P[P.length - 1][0], p[1] - P[P.length - 1][1]);
    P.push(p); U.push(u);
  }
  const length = u;
  const width = (uu) => 2.5 + 0.4 * Math.sin(uu * 0.21 + 1.3);          // 2.1 .. 2.9 m
  const bedDepth = (uu) => 0.45 + 0.15 * Math.sin(uu * 0.17 + 0.4);      // below the water surface at the centre
  function segAt(uu) {
    let lo = 0, hi = U.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (U[m] <= uu) lo = m; else hi = m; }
    return lo;
  }
  function sample(uu) {
    uu = clamp(uu, 0, length);
    const i = Math.min(segAt(uu), P.length - 2);
    const a = P[i], b = P[i + 1], L = U[i + 1] - U[i] || 1, f = (uu - U[i]) / L;
    const tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L;
    return { u: uu, x: lerp(a[0], b[0], f), z: lerp(a[1], b[1], f), tx, tz, nx: -tz, nz: tx, width: width(uu), bedDepth: bedDepth(uu), y: waterY };
  }
  // nearest point on the centreline; x is monotone along the centreline so only nearby segments are searched
  function nearest(x, z) {
    const i0 = clamp(Math.floor((x - X0) / DX), 0, P.length - 2);
    let best = Infinity, bi = i0, bf = 0;
    for (let i = Math.max(0, i0 - 8); i <= Math.min(P.length - 2, i0 + 8); i++) {
      const a = P[i], b = P[i + 1];
      const ex = b[0] - a[0], ez = b[1] - a[1], l2 = ex * ex + ez * ez;
      const f = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / l2, 0, 1);
      const dx = x - (a[0] + ex * f), dz = z - (a[1] + ez * f), d2 = dx * dx + dz * dz;
      if (d2 < best) { best = d2; bi = i; bf = f; }
    }
    const uu = U[bi] + (U[bi + 1] - U[bi]) * bf;
    const s = sample(uu);
    const d = (x - s.x) * s.nx + (z - s.z) * s.nz;               // signed: + far bank, - near (shed) bank
    return { u: uu, x: s.x, z: s.z, d, dist: Math.abs(d), side: Math.sign(d) || 1, edge: Math.abs(d) - s.width / 2, width: s.width, tx: s.tx, tz: s.tz, nx: s.nx, nz: s.nz };
  }
  const uAtX = (x) => nearest(x, zc(x)).u;
  return { centerline: P, u: U, length, width, bedDepth, waterY, sample, nearest, uAtX, zAtX: zc, flowDir: -1, flowSpeed: 0.18 };
}

// ---------------------------------------------------------------------------------------------------------------
// layout
// ---------------------------------------------------------------------------------------------------------------
export function buildLayout(seed = 'creekside') {
  const creek = buildCreek();
  const R = (name) => streamOf(seed, `layout:${name}`);

  // ---- shed and the objects inside (fixed) ------------------------------------------------------------------
  const floorY = 0.15;
  const shed = {
    id: 'shed', x: 0, z: 0, rot: 0, w: 4.5, d: 3.5, floorY, wallT: 0.05,
    eaveY: 2.3,            // front eave (open side, +z): the roof slopes down towards the creek, drips fall here
    backEaveY: 2.9, overhang: 0.45, openSide: '+z',
    inner: { x0: -2.2, x1: 2.2, z0: -1.7, z1: 1.75 },   // inner faces of the walls (front is open)
  };
  const forge = { id: 'forge', x: -1.3, z: -1.05, rot: 0, w: 1.2, d: 1.0, y: floorY + 0.85, fire: { x: -1.38, z: -1.12, r: 0.26 },
    hoodBottom: 1.65, hoodTop: 2.25, chimneyTop: 3.7, support: 'floor', contactY: floorY };
  forge.hoodTop = forge.hoodTop; forge.hearthTop = forge.y;
  const anvil = { id: 'anvil', x: -0.75, z: 0.45, rot: 0.25, y: floorY, stumpH: 0.5, faceY: floorY + 0.8, length: 0.62, width: 0.16, support: 'floor', contact: 'bottom' };
  const bench = { id: 'bench', x: 1.9, z: 0, rot: Math.PI / 2, len: 1.7, depth: 0.6, topY: floorY + 0.85, thick: 0.07, y: floorY, support: 'floor', contact: 'bottom' };
  const door = { id: 'door', x: -2.25, z: 0.95, rot: -Math.PI / 2, w: 0.85, h: 1.9, y: floorY, facing: '-x', hingeSide: 'front' };
  const quenchBucket = { id: 'quenchBucket', x: -0.25, z: -1.05, y: floorY, r: 0.17, h: 0.36, support: 'floor', contact: 'bottom' };
  const rack = { id: 'rack', x: 2.17, y: 1.45, z: 0.05, rot: -Math.PI / 2, w: 0.5, d: 0.05, h: 0.06, support: 'rightWall', note: 'knife rack on the right wall, faces -x; y = rack top' };
  const tray = { id: 'tray', x: 1.82, z: 0.12, rot: 0.1, y: bench.topY, w: 0.18, d: 0.13, h: 0.022, floorT: 0.004, support: 'bench', contact: 'bottom' };
  const supportsY = { floor: floorY, bench: bench.topY, forge: forge.y, anvil: anvil.faceY, tray: bench.topY + tray.floorT, rack: rack.y };

  const heroes = [
    { id: 'kettle', x: -0.88, z: -0.72, rot: 0.6, y: forge.y, support: 'forge', contact: 'bottom', size: { r: 0.12, h: 0.24 } },
    { id: 'knife', x: 2.14, z: 0.05, rot: -Math.PI / 2, y: rack.y, support: 'rack', contact: 'hang', size: { len: 0.32 } },
    { id: 'bowl', x: 1.85, z: 0.5, rot: 0, y: bench.topY, support: 'bench', contact: 'bottom', size: { r: 0.065, h: 0.07 } },
    { id: 'ring', x: 1.82, z: 0.12, rot: 0.4, y: bench.topY + tray.floorT, support: 'tray', contact: 'bottom', size: { r: 0.011 } },
    { id: 'tank', x: 1.75, z: -1.3, rot: 0.35, y: floorY, support: 'floor', contact: 'lean', leanAgainst: 'backWall', modern: true, size: { len: 0.55, w: 0.3, h: 0.28 } },
  ];
  const tools = [
    { id: 'hammer1', kind: 'hammer', x: 1.86, z: -0.22, rot: 1.35, y: bench.topY, support: 'bench', contact: 'bottom', len: 0.3 },
    { id: 'tongs1', kind: 'tongs', x: 1.88, z: -0.6, rot: 0.25, y: bench.topY, support: 'bench', contact: 'bottom', len: 0.45 },
    { id: 'hammer2', kind: 'hammer', x: -0.68, z: 0.42, rot: 0.25 + 1.5, y: anvil.faceY, support: 'anvil', contact: 'bottom', len: 0.3 },
  ];

  // ---- trough and flume (outside, right of the shed, upstream side) --------------------------------------------
  const trough = { id: 'trough', x: 3.7, z: 0.5, rot: Math.PI / 2, w: 1.4, d: 0.55, h: 0.62, depth: 0.32, wallT: 0.08 };
  trough.waterY = trough.h - 0.06;
  // terrain is defined below; spout endpoints are filled after `height` exists

  // ---- boulder and mud bank on the near bank -------------------------------------------------------------------
  const bx = -8.5, bn = creek.nearest(bx, creek.zAtX(bx));
  const bs = creek.sample(bn.u);
  const boulderD = -(bs.width / 2 + 0.45);                          // centre 0.45 m inland from the near water edge
  const boulder = { id: 'boulder', x: bs.x + bs.nx * boulderD, z: bs.z + bs.nz * boulderD, r: 1.1, sink: 0.35, y: 0 };

  const mudX0 = -5.5, mudX1 = 1.5, mudOuter = 2.0, mudInner = -0.15;
  const mudbank = { id: 'mudbank', side: -1, x0: mudX0, x1: mudX1, innerEdge: mudInner, outerEdge: mudOuter, polygon: [] };
  {
    const a = [], b = [];
    for (let x = mudX0; x <= mudX1 + 1e-9; x += 0.5) {
      const s = creek.sample(creek.uAtX(x));
      const e1 = -(s.width / 2 + mudInner), e2 = -(s.width / 2 + mudOuter);
      a.push([s.x + s.nx * e1, s.z + s.nz * e1]);
      b.push([s.x + s.nx * e2, s.z + s.nz * e2]);
    }
    mudbank.polygon = a.concat(b.reverse());
    mudbank.u0 = creek.uAtX(mudX0); mudbank.u1 = creek.uAtX(mudX1);
  }

  // ---- terrain ------------------------------------------------------------------------------------------------
  const PAD = { x0: -3.4, x1: 4.6, z0: -3.0, z1: 2.9 };            // level pad around shed and trough
  function ground(x, z) {
    let h = 0;
    h += 0.16 * softplus(-3.2 - z, 1.2);                            // rises behind the shed into the forest
    h += 0.07 * softplus(x - 3.0, 1.5);                             // rises upstream (+x)
    h += 0.22 * fbm2(x * 0.13, z * 0.13) + 0.04 * vnoise(x * 0.9, z * 0.9);
    const n = creek.nearest(x, z);
    if (n.side > 0) h += 0.09 * softplus(n.edge - 1.5, 1.5);        // far bank rises towards the trees
    // flatten the shed / trough pad
    const px = Math.max(PAD.x0 - x, 0, x - PAD.x1), pz = Math.max(PAD.z0 - z, 0, z - PAD.z1);
    const pad = 1 - smoothstep(0, 1.4, Math.hypot(px, pz));
    return lerp(h, 0, pad);
  }
  function height(x, z) {
    const n = creek.nearest(x, z);
    const g = ground(x, z);
    const hw = n.width / 2;
    if (n.dist < hw) {
      const q = n.dist / hw;
      return creek.waterY - creek.bedDepth(n.u) * (1 - q * q);
    }
    const nearMud = n.side < 0 && x > mudX0 - 1 && x < mudX1 + 1;
    const bankW = n.side < 0 ? (nearMud ? 2.4 : 1.4) : 1.1;
    const s = smoothstep(0, 1, (n.dist - hw) / bankW);
    return lerp(creek.waterY, Math.max(g, creek.waterY + 0.05), nearMud ? Math.pow(s, 0.8) : s);
  }
  function normal(x, z, e = 0.05) {
    const hx = height(x + e, z) - height(x - e, z), hz = height(x, z + e) - height(x, z - e);
    const nx = -hx, ny = 2 * e, nz = -hz, l = Math.hypot(nx, ny, nz);
    return [nx / l, ny / l, nz / l];
  }
  const terrain = { id: 'terrain', height, normal, ground, bounds: { x0: -34, x1: 34, z0: -24, z1: 34 }, pad: PAD };

  boulder.y = height(boulder.x, boulder.z) + boulder.r * boulder.sink;     // centre; ~0.75 r visible above ground

  // flume: from higher ground upstream down to an outlet over the trough's back end
  {
    const outlet = [trough.x, trough.h + 0.4, trough.z - trough.w / 2 + 0.25];
    const fx = 9.2, fz = -0.4;
    const fromY = Math.max(height(fx, fz) + 0.9, outlet[1] + 0.25);
    trough.spout = { id: 'spout', outlet, from: [fx, fromY, fz], width: 0.14, depth: 0.1, flow: 0.4 /* litres/s */ };
  }

  // ---- duck loop: out on one side of the centreline, back on the other -------------------------------------------
  const duckPath = { id: 'duck', y: creek.waterY, speed: 0.35, closed: true, points: [] };
  {
    const u0 = creek.uAtX(-7), u1 = creek.uAtX(5), off = 0.45;
    const pts = [];
    for (let u = u0; u <= u1; u += 0.5) { const s = creek.sample(u); pts.push([s.x + s.nx * off, s.z + s.nz * off]); }
    for (let k = 1; k < 6; k++) { const s = creek.sample(u1), a = (k / 6) * Math.PI; pts.push([s.x + s.tx * Math.sin(a) * 0.4 + s.nx * off * Math.cos(a), s.z + s.tz * Math.sin(a) * 0.4 + s.nz * off * Math.cos(a)]); }
    for (let u = u1; u >= u0; u -= 0.5) { const s = creek.sample(u); pts.push([s.x - s.nx * off, s.z - s.nz * off]); }
    for (let k = 1; k < 6; k++) { const s = creek.sample(u0), a = (k / 6) * Math.PI; pts.push([s.x - s.tx * Math.sin(a) * 0.4 - s.nx * off * Math.cos(a), s.z - s.tz * Math.sin(a) * 0.4 - s.nz * off * Math.cos(a)]); }
    duckPath.points = pts;
    let L = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; L += Math.hypot(b[0] - a[0], b[1] - a[1]); }
    duckPath.length = L;
  }

  // ---- walk area: near bank and shed front (shed interior included; the camera module keeps out of solids) ----
  const walkArea = { id: 'walkArea', eyeHeight: 1.6, polygon: [] };
  {
    const edge = [];
    for (let x = -13; x <= 9 + 1e-9; x += 1) {
      const s = creek.sample(creek.uAtX(x)), e = -(s.width / 2 + 0.4);
      edge.push([s.x + s.nx * e, s.z + s.nz * e]);
    }
    walkArea.polygon = [...edge, [9, -3.2], [-13, -3.2]];
  }
  const insidePoly = (poly, x, z) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, zi] = poly[i], [xj, zj] = poly[j];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
  };
  walkArea.contains = (x, z) => insidePoly(walkArea.polygon, x, z);
  mudbank.contains = (x, z) => insidePoly(mudbank.polygon, x, z);
  const orbit = { target: [0, 1.0, 2.5], minDist: 2.0, maxDist: 26, minHeight: 0.3, maxPolarDeg: 88 };

  // ---- views -----------------------------------------------------------------------------------------------------
  const B = boulder, bTop = B.y + B.r * 0.75;
  const add = (p, q) => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
  const bc = [B.x, B.y, B.z];
  const hero = heroes.reduce((m, h) => ((m[h.id] = h), m), {});
  const tOf = (o, dy) => [o.x, o.y + dy, o.z];
  const views = {
    hero: { pos: [7.0, 3.6, 15.5], target: [-0.3, 0.9, 1.2], fov: 40, sees: ['shed', 'forge', 'trough', 'creek', 'anvil'] },
    shed: { pos: [0.6, 1.65, 5.2], target: [-0.2, 1.0, -0.6], fov: 45, sees: ['forge', 'anvil', 'bench', 'kettle', 'quenchBucket'] },
    creek: { pos: [-4.0, 1.4, 5.0], target: [1.5, -0.3, 8.3], fov: 50, sees: ['creek', 'mudbank', 'duck'] },
    mud: { pos: [-2.0, 1.5, 4.3], target: [-2.2, -0.2, 6.7], fov: 50, sees: ['mudbank'] },
    boulder: { pos: add(bc, [3.4, 1.0, -2.6]), target: add(bc, [0, 0.3, 0]), fov: 45, sees: ['boulder'] },
    boulderClose: { pos: add(bc, [1.75, 0.65, -1.45]), target: add(bc, [0, 0.35, 0]), fov: 45, sees: ['boulder'] },
    boulderGraze: { pos: [B.x + 3.4, bTop + 0.08, B.z + 0.2], target: [B.x, bTop, B.z], fov: 40, sees: ['boulder'] },
    boulderKnob0: { pos: add(bc, [1.75, 0.65, -1.45]), target: add(bc, [0, 0.35, 0]), fov: 45, knob: 0, sees: ['boulder'],
      note: 'same pose as boulderClose; the boulder module reads `knob` (0) to set its detail/moss knob' },
    boulderKnobMax: { pos: add(bc, [1.75, 0.65, -1.45]), target: add(bc, [0, 0.35, 0]), fov: 45, knob: 1, sees: ['boulder'] },
    trough: { pos: [6.2, 1.7, 2.6], target: [3.7, 0.55, 0.5], fov: 45, sees: ['trough', 'spout'] },
    door: { pos: [-5.0, 1.55, 2.4], target: [-2.3, 1.0, 0.95], fov: 45, sees: ['door'] },
    bench: { pos: [0.2, 1.6, 1.2], target: [1.9, 1.0, 0.0], fov: 45, sees: ['bench', 'bowl', 'ring', 'tray', 'hammer1', 'tongs1', 'knife'] },
    anvil: { pos: [0.9, 1.5, 1.9], target: [-0.75, 0.85, 0.45], fov: 45, sees: ['anvil', 'hammer2'] },
    tank: { pos: [0.3, 1.4, 0.6], target: [1.75, 0.3, -1.3], fov: 45, sees: ['tank'] },
    shedOut: { pos: [-0.85, 1.62, -0.25], target: [0.3, 0.55, 4.2], fov: 60, sees: [], note: 'round 4: inside, beside the hearth, looking out through the open front (eye adaptation check; same as ?aecam=out)' },
    inspect: {
      kettle: { target: tOf(hero.kettle, 0.12), distance: 0.6, minDist: 0.25, maxDist: 1.2, dir: [0.5, 0.45, 0.74] },
      knife: { target: tOf(hero.knife, -0.15), distance: 0.45, minDist: 0.15, maxDist: 0.9, dir: [-0.82, 0.15, 0.55] },
      bowl: { target: tOf(hero.bowl, 0.035), distance: 0.45, minDist: 0.18, maxDist: 1.0, dir: [-0.6, 0.6, 0.53] },
      ring: { target: tOf(hero.ring, 0.01), distance: 0.12, minDist: 0.05, maxDist: 0.35, dir: [-0.5, 0.72, 0.48] },
      tank: { target: tOf(hero.tank, 0.18), distance: 1.0, minDist: 0.45, maxDist: 2.0, dir: [-0.62, 0.35, 0.7] },
      anvil: { target: [anvil.x, anvil.faceY - 0.05, anvil.z], distance: 1.1, minDist: 0.45, maxDist: 2.0, dir: [0.5, 0.5, 0.7] },
      door: { target: [door.x, door.y + 1.0, door.z], distance: 1.6, minDist: 0.7, maxDist: 3.0, dir: [-0.95, 0.12, 0.28] },
      bench: { target: [bench.x, bench.topY + 0.05, bench.z], distance: 1.3, minDist: 0.6, maxDist: 2.5, dir: [-0.72, 0.42, 0.55] },
    },
  };
  for (const v of Object.values(views.inspect)) {
    const l = Math.hypot(...v.dir); v.dir = v.dir.map((c) => c / l);
    v.pos = v.target.map((c, i) => c + v.dir[i] * v.distance);
  }

  // ---- reeds: clumps along both banks at the water line ----------------------------------------------------------
  const reeds = [];
  {
    const r = R('reeds');
    for (let x = -24; x <= 24; x += 0.8) {
      for (const side of [-1, 1]) {
        if (r() > 0.68) continue;
        const xx = x + (r() - 0.5) * 0.6;
        const s = creek.sample(creek.uAtX(xx));
        const e = side * (s.width / 2 + lerp(-0.25, 0.6, r()));
        const px = s.x + s.nx * e, pz = s.z + s.nz * e;
        if (side < 0 && px > mudX0 - 0.3 && px < mudX1 + 0.3) continue;           // the mud bank stays bare
        if (Math.hypot(px - boulder.x, pz - boulder.z) < boulder.r + 0.5) continue;
        reeds.push({ id: `reed${reeds.length}`, x: px, z: pz, y: height(px, pz), side, r: lerp(0.22, 0.5, r()), h: lerp(0.9, 1.6, r()), n: Math.round(lerp(12, 30, r())) });
      }
    }
  }

  // ---- trees: behind the shed and beyond the far bank, kept off every view line ------------------------------------
  const trees = [];
  {
    const r = R('trees');
    const viewList = Object.entries(views).filter(([k]) => k !== 'inspect').map(([, v]) => v);
    const segDist = (p, a, b) => {
      const ex = b[0] - a[0], ez = b[2] - a[2], l2 = ex * ex + ez * ez || 1;
      const f = clamp(((p[0] - a[0]) * ex + (p[1] - a[2]) * ez) / l2, 0, 1);
      return Math.hypot(p[0] - (a[0] + ex * f), p[1] - (a[2] + ez * f));
    };
    for (let tries = 0; tries < 2500 && trees.length < 80; tries++) {
      const behind = r() < 0.45;
      const x = lerp(-30, 30, r());
      let z;
      if (behind) z = lerp(-22, -5, r());
      else { const s = creek.sample(creek.uAtX(x)); z = s.z + s.width / 2 + lerp(3.0, 22, Math.pow(r(), 0.8)); }
      const kind = r() < 0.62 ? 'conifer' : 'alder';
      const h = kind === 'conifer' ? lerp(9, 16, r()) : lerp(7, 12, r());
      const rad = kind === 'conifer' ? h * 0.2 : h * 0.3;
      if (x > -4.5 && x < 10.5 && z > -5.5 && z < 2) continue;                      // shed, trough, flume
      if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.4)) continue;
      const y0 = height(x, z);
      if (viewList.some((v) => Math.hypot(v.pos[0] - x, v.pos[2] - z) < rad + 1.5 || segDist([x, z], v.pos, v.target) < rad * 0.5 + 0.6)) continue;
      // nothing between a view and its subject: no tree in a view's frame nearer than its target (+2 m)
      if (viewList.some((v) => {
        const dt = Math.hypot(v.target[0] - v.pos[0], v.target[2] - v.pos[2]) + 2;
        if (Math.hypot(x - v.pos[0], z - v.pos[2]) > dt) return false;
        return [0.15, 0.5, 0.85].some((f) => seesPoint(v, [x, y0 + h * f, z])) || seesPoint(v, [x + rad, y0 + h * 0.3, z]) || seesPoint(v, [x - rad, y0 + h * 0.3, z]);
      })) continue;
      trees.push({ id: `tree${trees.length}`, x, z, y: y0, kind, h, r: rad, lean: (r() - 0.5) * 0.06 });
    }
  }

  // ---- ids that must end up with a visible mesh (__check layoutWithoutMesh), and their owners --------------------
  const owners = {
    terrain: 'B1', mudbank: 'B1', boulder: 'B1', reeds: 'B1', trees: 'B1',
    creek: 'B2', trough: 'B2', spout: 'B2', duck: 'B2',
    shed: 'B3', door: 'B3', forge: 'B3/B5 (hearth B3, fire B5)', anvil: 'B3', bench: 'B3', rack: 'B3', tray: 'B3', quenchBucket: 'B3',
    hammer1: 'B3', tongs1: 'B3', hammer2: 'B3',
    kettle: 'B4', knife: 'B4', bowl: 'B4', ring: 'B4', tank: 'B4',
  };
  const ids = Object.keys(owners);

  // props that rest on something: checked by floatingProps / propOverlaps
  const props = [anvil, bench, quenchBucket, tray, ...heroes, ...tools].map((p) => ({ id: p.id, support: p.support, contact: p.contact || 'bottom', y: p.y }));
  const supportPairs = props.map((p) => [p.id, p.support]).concat([['knife', 'bench'], ['tray', 'ring']]);

  const layout = {
    seed, terrain, creek, shed, forge, anvil, bench, door, quenchBucket, rack, tray, heroes, tools, trough, boulder, mudbank,
    reeds, trees, duckPath, walkArea, orbit, views, ids, owners, props, supportPairs, supportsY,
    byId(id) {
      if (id in this && this[id] && typeof this[id] === 'object' && !Array.isArray(this[id])) return this[id];
      return heroes.find((h) => h.id === id) || tools.find((t) => t.id === id) || (id === 'spout' ? trough.spout : id === 'duck' ? duckPath : null);
    },
    /** representative world point of a layout id (for in-view checks) */
    anchor(id) {
      const o = this.byId(id);
      if (id === 'creek') return [2, creek.waterY, creek.zAtX(2)];
      if (id === 'mudbank') { const p = mudbank.polygon; const m = p[Math.floor(p.length / 4)]; return [m[0], height(m[0], m[1]) + 0.05, m[1]]; }
      if (id === 'duck') { const m = duckPath.points[Math.floor(duckPath.points.length / 4)]; return [m[0], creek.waterY + 0.1, m[1]]; }
      if (id === 'spout') return trough.spout.outlet;
      if (id === 'boulder') return [boulder.x, boulder.y + boulder.r * 0.3, boulder.z];
      if (id === 'trough') return [trough.x, trough.h * 0.6, trough.z];
      if (id === 'shed') return [shed.x, 1.2, shed.z];
      if (id === 'forge') return [forge.x, forge.y, forge.z];
      if (id === 'door') return [door.x, door.y + 1.0, door.z];
      if (id === 'anvil') return [anvil.x, anvil.faceY, anvil.z];
      if (id === 'bench') return [bench.x, bench.topY, bench.z];
      if (id === 'rack') return [rack.x, rack.y, rack.z];
      if (!o) return null;
      return [o.x, (o.y ?? height(o.x, o.z)) + (id === 'knife' ? -0.15 : 0.03), o.z];
    },
    /** pure checks of the layout itself (no meshes): views reachable, objects in frame, trees off view lines */
    validate() {
      const out = { viewsOutOfReach: [], viewsNotSeeing: [], viewsUnderground: [] };
      const check = (name, v) => {
        const [x, y, z] = v.pos;
        const dOrbit = Math.hypot(x - orbit.target[0], y - orbit.target[1], z - orbit.target[2]);
        const inWalk = walkArea.contains(x, z);
        const inOrbit = dOrbit >= orbit.minDist && dOrbit <= orbit.maxDist;
        if (!inWalk && !inOrbit) out.viewsOutOfReach.push(name);
        if (y < height(x, z) + 0.05) out.viewsUnderground.push(name);
        for (const id of v.sees || []) {
          const a = this.anchor(id); if (!a) continue;
          if (!seesPoint(v, a)) out.viewsNotSeeing.push(`${name}:${id}`);
        }
      };
      for (const [k, v] of Object.entries(views)) if (k !== 'inspect') check(k, v);
      for (const [k, v] of Object.entries(views.inspect)) check(`inspect.${k}`, { ...v, fov: 40, sees: [k] });
      return out;
    },
  };
  return layout;
}

function softplus(x, k) { return Math.log1p(Math.exp(x / k)) * k; }

/** true when point a projects inside a 16:9 frame of view v (pinhole, vertical fov in degrees) */
export function seesPoint(v, a, aspect = 16 / 9) {
  const f = [v.target[0] - v.pos[0], v.target[1] - v.pos[1], v.target[2] - v.pos[2]];
  const fl = Math.hypot(...f); f[0] /= fl; f[1] /= fl; f[2] /= fl;
  let r = [f[2], 0, -f[0]]; const rl = Math.hypot(...r) || 1; r = r.map((c) => -c / rl);   // right = f × up
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const d = [a[0] - v.pos[0], a[1] - v.pos[1], a[2] - v.pos[2]];
  const zf = d[0] * f[0] + d[1] * f[1] + d[2] * f[2];
  if (zf <= 0.05) return false;
  const t = Math.tan(((v.fov || 45) * Math.PI) / 360);
  const sx = (d[0] * r[0] + d[1] * r[1] + d[2] * r[2]) / (zf * t * aspect);
  const sy = (d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / (zf * t);
  return Math.abs(sx) <= 0.95 && Math.abs(sy) <= 0.95;
}
