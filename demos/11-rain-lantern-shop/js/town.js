// town.js - demo 11 "Rain at the lantern shop": the riverside row of Hoi An-style shophouses (the lantern shop in the
// middle), yin-yang tile roofs built as ribbed rows, pentroofs, balcony, door eyes, the shop interior props, the quay
// with steps, the street tree with roots and lantern wires, the assembly-hall gate (the one swept roof), moored
// sampans, the far bank silhouettes and a foreground leaf cut-out.
// Conventions (CONTRACT.md): metres, y up; quay top y = 0, quay edge z = 0, water y = -1.1; UVs in metres
// (u along the surface's horizontal, v up or down-slope; roof tiles: u along the eave, v down-slope).
// Static geometry is merged into one mesh per material; repeated pieces (lanterns, leaf cards) are instanced.
// Vertex colour carries a grey AO / dirt factor (r = g = b) for materials that enable vertexColors.

const DEG = Math.PI / 180, TAU = Math.PI * 2;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s, seed) {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// Swept-roof height above the eave plane (recipe asian-curved-roof): Chebyshev distance from the ridge, sagging
// slope, uplift weighted by the corner term so only the corners sweep.
function roofY(u, v, o) {
  const ax = Math.max(0, (Math.abs(u) - o.ridge) / (1 - o.ridge)), az = Math.abs(v);
  const t = Math.max(ax, az), corner = Math.min(ax, az);
  const sag = o.H * Math.pow(1 - t, o.p);
  const lift = o.L * o.H * ss(o.t0, 1, t) * (o.base + (1 - o.base) * Math.pow(corner, o.q));
  return sag + lift;
}

export async function create(ctx) {
  const THREE = ctx.THREE;
  const scene = ctx.scene;
  const QL = ctx.q === 'low' ? 0 : ctx.q === 'high' ? 2 : 1;
  // One draw from the shared stream seeds this module's own named streams, so later edits inside one feature do not
  // reshuffle the others (scene-assembly.md section 7).
  const seedBase = (typeof ctx.rng === 'function') ? (Math.floor(ctx.rng() * 4294967296) >>> 0) : ((ctx.seed ?? 11) >>> 0);
  const stream = (name) => mulberry32(hashStr(name, seedBase));
  const layout = ctx.layout || (ctx.layout = {});

  const root = new THREE.Group(); root.name = 'town'; scene.add(root);
  const ownedMats = new Set(), ownedTex = new Set();
  const stats = { normalsDown: 0, topVerts: 0, hipSpeckles: 0, cornerLiftRatio: 0, sweptRoofs: 0, doorEyes: 0, doorEyeDiscs: 0 };
  const colliders = [];
  const lightHints = [];

  // ---------------------------------------------------------------- materials
  const FALLBACK = {
    wallTurmeric: 0xd8aa3c, plaster: 0xd9cdb4, tileOld: 0x5a463a, tileNew: 0x9c4f32, tileGlazedGreen: 0x3d7a58,
    ridgeMortar: 0xb9b3a6, timberDark: 0x4f3320, shutterTeal: 0x2f7f7a, shutterGreen: 0x3f7a3a, plankWood: 0x6b4a2e,
    stonePaving: 0x3a3f46, quayStone: 0x4a4d50, brickGrey: 0x6a6c6e, fasciaRedGold: 0xa3302a, barkMoss: 0x4a4a32,
    silkLantern: 0xc63a2e, lanternFrame: 0x3a2a1c, glassJar: 0x9fb8b0, brass: 0xb08d3e, boatHull: 0x5a4632,
    boatEye: 0xe8e0d0, paper: 0xe8dcc0, leafCutout: 0x2f4a26, darkInterior: 0x2a2420, farSilhouette: 0x1b2638,
  };
  const matCache = new Map();
  function M(name, opts) {
    const key = name + '|' + JSON.stringify(opts || {});
    if (matCache.has(key)) return matCache.get(key);
    let m = null;
    try { m = ctx.materials && ctx.materials.get ? ctx.materials.get(name, opts) : null; }
    catch (e) { console.warn('[town] materials.get failed for', name, e); }
    if (!m) {
      const c = name === 'silkLantern' && opts && opts.color != null ? opts.color : (FALLBACK[name] ?? 0x888888);
      m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 });
      if (name === 'silkLantern') { m.emissive = new THREE.Color(c); m.emissiveIntensity = 1.2; }
      ownedMats.add(m);
    }
    matCache.set(key, m); return m;
  }
  // Own unlit material for lit windows, interior glow and far-bank lights (vertex colour = emitted colour, linear).
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  glowMat.name = 'town-glow'; ownedMats.add(glowMat);

  // ---------------------------------------------------------------- buckets (one merged mesh per material)
  const buckets = new Map();
  function B(name, opts, extra) {
    const key = name + '|' + JSON.stringify(opts || {});
    let e = buckets.get(key);
    if (!e) { e = { name, opts, p: [], n: [], uv: [], c: [], i: [], extra: extra || {} }; buckets.set(key, e); }
    return e;
  }
  // Grouped so few materials result (materials caches opts by value): age in 2 steps, main eave in 3 steps.
  const bWall = (age, eave, back) => {
    const a = age < 0.7 ? 0.55 : 0.85, e = eave < 4.6 ? 4.2 : eave < 5.3 ? 5.1 : 5.6;
    return back ? B('wallTurmeric', { age: a, eaveY: [3.15, e], plot: 'back' }, { noReflect: true, cast: false }) : B('wallTurmeric', { age: a, eaveY: [3.15, e] });
  };
  const bGlow = B('glow', null, { mat: glowMat, cast: false });

  const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _nm = new THREE.Matrix3();

  // data: {pos, uv, idx, col?(grey per vertex or rgb per vertex), nor?}; opt: {facing:[x,y,z], stat, rgb:[r,g,b]}
  function appendMesh(b, d, opt = {}) {
    const pos = d.pos, uv = d.uv, nV = pos.length / 3;
    let idx = d.idx, nor = d.nor;
    if (!nor) {
      nor = new Float32Array(pos.length);
      for (let k = 0; k < idx.length; k += 3) {
        const a = idx[k] * 3, c = idx[k + 1] * 3, e = idx[k + 2] * 3;
        const ux = pos[c] - pos[a], uy = pos[c + 1] - pos[a + 1], uz = pos[c + 2] - pos[a + 2];
        const vx = pos[e] - pos[a], vy = pos[e + 1] - pos[a + 1], vz = pos[e + 2] - pos[a + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        nor[a] += nx; nor[a + 1] += ny; nor[a + 2] += nz;
        nor[c] += nx; nor[c + 1] += ny; nor[c + 2] += nz;
        nor[e] += nx; nor[e + 1] += ny; nor[e + 2] += nz;
      }
      if (opt.facing) {
        let s = 0; const f = opt.facing;
        for (let v = 0; v < nV; v++) s += nor[v * 3] * f[0] + nor[v * 3 + 1] * f[1] + nor[v * 3 + 2] * f[2];
        if (s < 0) {
          const j = idx.slice();
          for (let k = 0; k < j.length; k += 3) { const t = j[k + 1]; j[k + 1] = j[k + 2]; j[k + 2] = t; }
          idx = j; for (let k = 0; k < nor.length; k++) nor[k] = -nor[k];
        }
      }
      for (let v = 0; v < nV; v++) {
        const x = nor[v * 3], y = nor[v * 3 + 1], z = nor[v * 3 + 2], l = Math.hypot(x, y, z);
        if (l < 1e-12) { const f = opt.facing || [0, 1, 0]; nor[v * 3] = f[0]; nor[v * 3 + 1] = f[1]; nor[v * 3 + 2] = f[2]; continue; } // vertex only in zero-area triangles (fan apex)
        nor[v * 3] = x / l; nor[v * 3 + 1] = y / l; nor[v * 3 + 2] = z / l;
      }
    }
    if (opt.stat) { for (let v = 0; v < nV; v++) { stats.topVerts++; if (nor[v * 3 + 1] <= 0) stats.normalsDown++; } }
    const base = b.p.length / 3;
    for (let k = 0; k < pos.length; k++) { b.p.push(pos[k]); b.n.push(nor[k]); }
    for (let k = 0; k < nV * 2; k++) b.uv.push(uv[k]);
    const col = d.col;
    for (let v = 0; v < nV; v++) {
      if (opt.rgb) b.c.push(opt.rgb[0], opt.rgb[1], opt.rgb[2]);
      else if (col && col.length === nV * 3) b.c.push(col[v * 3], col[v * 3 + 1], col[v * 3 + 2]);
      else { const g = col ? col[v] : 1; b.c.push(g, g, g); }
    }
    for (let k = 0; k < idx.length; k++) b.i.push(idx[k] + base);
    if (b === bGlow) {   // round 5: every self-lit piece is recorded for the lightsWithoutFixture check
      const bb = new THREE.Box3(); for (let k = 0; k < pos.length; k += 3) bb.expandByPoint(_v.set(pos[k], pos[k + 1], pos[k + 2]));
      glowChunks.push(bb);
    }
  }
  const glowChunks = [];

  function gridData(nu, nv, fn) {
    const pos = [], uv = [], col = [], idx = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const r = fn(i, j); pos.push(r[0], r[1], r[2]); uv.push(r[3], r[4]); col.push(r[5] ?? 1);
    }
    const W = nu + 1;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = j * W + i; idx.push(a, a + 1, a + W + 1, a, a + W + 1, a + W);
    }
    return { pos, uv, col, idx };
  }

  // Axis-aligned box in the local frame of o.m (Matrix4, optional). UVs in metres from local coordinates.
  // o.skip: string with face names to skip ('px nx py ny pz nz'); o.ao: [bottom, top] grey factor.
  function box(b, cx, cy, cz, w, h, d, o = {}) {
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const F = [
      ['pz', [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], (p) => [p[0], p[1]]],
      ['nz', [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], (p) => [-p[0], p[1]]],
      ['px', [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], (p) => [-p[2], p[1]]],
      ['nx', [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], (p) => [p[2], p[1]]],
      ['py', [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], (p) => [p[0], -p[2]]],
      ['ny', [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], (p) => [p[0], p[2]]],
    ];
    const pos = [], uv = [], col = [], idx = [], nor = [];
    const ao = o.ao || [1, 1];
    if (o.m) _nm.getNormalMatrix(o.m);
    for (const [name, cs, nn, uvf] of F) {
      if (o.skip && o.skip.includes(name)) continue;
      const base = pos.length / 3;
      _n.set(nn[0], nn[1], nn[2]); if (o.m) _n.applyMatrix3(_nm).normalize();
      for (const c of cs) {
        const t = uvf(c); uv.push(t[0], t[1]);
        col.push(lerp(ao[0], ao[1], (c[1] - y0) / (h || 1)));
        _v.set(c[0], c[1], c[2]); if (o.m) _v.applyMatrix4(o.m);
        pos.push(_v.x, _v.y, _v.z); nor.push(_n.x, _n.y, _n.z);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    appendMesh(b, { pos, uv, col, idx, nor }, { rgb: o.rgb });
  }

  // Quad from 4 corners (counter-clockwise seen from the front); uv in metres along (c1-c0) and (c3-c0).
  function quad(b, c0, c1, c2, c3, o = {}) {
    const ux = c1[0] - c0[0], uy = c1[1] - c0[1], uz = c1[2] - c0[2], lu = Math.hypot(ux, uy, uz);
    const vx = c3[0] - c0[0], vy = c3[1] - c0[1], vz = c3[2] - c0[2], lv = Math.hypot(vx, vy, vz);
    const u0 = o.u0 ?? 0, v0 = o.v0 ?? 0;
    const uv = o.uv01 ? [0, 0, 1, 0, 1, 1, 0, 1] : [u0, v0, u0 + lu, v0, u0 + lu, v0 + lv, u0, v0 + lv];
    appendMesh(b, { pos: [...c0, ...c1, ...c2, ...c3], uv, idx: [0, 1, 2, 0, 2, 3], col: o.col }, { facing: o.facing, rgb: o.rgb });
  }

  // Lathe around local +y: profile [[r, y], ...] bottom to top; o.rFn(angle, j) radius multiplier; o.m matrix.
  function latheData(profile, seg, o = {}) {
    const d = gridData(seg, profile.length - 1, (i, j) => {
      const a = (i / seg) * TAU, pr = profile[j], r = pr[0] * (o.rFn ? o.rFn(a, j) : 1);
      return [r * Math.cos(a), pr[1], -r * Math.sin(a), (i / seg) * TAU * Math.max(pr[0], 0.02), pr[1], pr[2] ?? 1];
    });
    if (o.m) for (let k = 0; k < d.pos.length; k += 3) {
      _v.set(d.pos[k], d.pos[k + 1], d.pos[k + 2]).applyMatrix4(o.m); d.pos[k] = _v.x; d.pos[k + 1] = _v.y; d.pos[k + 2] = _v.z;
    }
    return d;
  }
  const lathe = (b, profile, seg, o = {}) => appendMesh(b, latheData(profile, seg, o));

  const anyPerp = (t) => (Math.abs(t.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).cross(t).normalize();
  function basisFromAxis(p0, p1) {
    const Y = new THREE.Vector3().subVectors(p1, p0); const len = Y.length(); Y.normalize();
    const X = anyPerp(Y), Z = new THREE.Vector3().crossVectors(X, Y);
    return { m: new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(p0), len };
  }
  // Cylinder / cone between two points.
  function cyl(b, p0, p1, r0, r1, seg, o = {}) {
    const { m, len } = basisFromAxis(p0, p1);
    const prof = [[r0, 0], [r1, len]];
    lathe(b, prof, seg, { m });
    if (o.caps) {
      for (const [y, r, sgn] of [[0, r0, -1], [len, r1, 1]]) {
        const pos = [0, y, 0], uv = [0, 0], idx = [];
        for (let i = 0; i <= seg; i++) { const a = (i / seg) * TAU; pos.push(r * Math.cos(a), y, -r * Math.sin(a)); uv.push(r * Math.cos(a), r * Math.sin(a)); }
        for (let i = 1; i <= seg; i++) idx.push(0, i, i + 1);
        for (let k = 0; k < pos.length; k += 3) { _v.set(pos[k], pos[k + 1], pos[k + 2]).applyMatrix4(m); pos[k] = _v.x; pos[k + 1] = _v.y; pos[k + 2] = _v.z; }
        const f = new THREE.Vector3(0, sgn, 0).transformDirection(m);
        appendMesh(b, { pos, uv, idx }, { facing: [f.x, f.y, f.z] });
      }
    }
  }

  // Tube along a curve with parallel-transport frames (geometry.md section 7); analytic normals.
  function tube(b, pts, rFn, seg, o = {}) {
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const L = curve.getLength();
    const n = o.n ?? Math.max(3, Math.ceil(L / (o.step ?? 0.15)));
    const P = curve.getSpacedPoints(n);
    const T = P.map((_, i) => curve.getTangentAt(i / n).normalize());
    const N = [anyPerp(T[0])];
    for (let i = 1; i <= n; i++) {
      const axis = new THREE.Vector3().crossVectors(T[i - 1], T[i]), s = axis.length();
      const Ni = N[i - 1].clone();
      if (s > 1e-6) Ni.applyAxisAngle(axis.multiplyScalar(1 / s), Math.atan2(s, T[i - 1].dot(T[i])));
      N.push(Ni);
    }
    const pos = [], nor = [], uv = [], col = [], idx = [];
    let arc = 0;
    for (let j = 0; j <= n; j++) {
      if (j > 0) arc += P[j].distanceTo(P[j - 1]);
      const Bv = new THREE.Vector3().crossVectors(T[j], N[j]);
      const r = rFn(j / n);
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * TAU, ca = Math.cos(a), sa = Math.sin(a);
        const nx = N[j].x * ca + Bv.x * sa, ny = N[j].y * ca + Bv.y * sa, nz = N[j].z * ca + Bv.z * sa;
        pos.push(P[j].x + nx * r, P[j].y + ny * r, P[j].z + nz * r); nor.push(nx, ny, nz);
        uv.push((i / seg) * TAU * (o.uR ?? r), arc); col.push(o.colFn ? o.colFn(j / n, ny) : 1);
      }
    }
    const W = seg + 1;
    for (let j = 0; j < n; j++) for (let i = 0; i < seg; i++) { const a = j * W + i; idx.push(a, a + 1, a + W + 1, a, a + W + 1, a + W); }
    appendMesh(b, { pos, nor, uv, col, idx });
    return { P, T, N, L };
  }

  // Prism along x with a convex cross-section polygon [[z, y], ...].
  function prismX(b, xa, xb, poly, o = {}) {
    let cz = 0, cy = 0; for (const p of poly) { cz += p[0]; cy += p[1]; } cz /= poly.length; cy /= poly.length;
    for (const [x, sgn] of [[xa, -1], [xb, 1]]) {
      if (o.skipCaps && o.skipCaps.includes(sgn)) continue;
      const pos = [], uv = [], idx = [];
      for (const p of poly) { pos.push(x, p[1], p[0]); uv.push(sgn > 0 ? -p[0] : p[0], p[1]); }
      for (let k = 1; k < poly.length - 1; k++) idx.push(0, k, k + 1);
      appendMesh(b, { pos, uv, idx }, { facing: [sgn, 0, 0], rgb: o.rgb });
    }
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k], q = poly[(k + 1) % poly.length];
      const ez = q[0] - p[0], ey = q[1] - p[1];
      let nz = ey, ny = -ez; const mz = (p[0] + q[0]) / 2 - cz, my = (p[1] + q[1]) / 2 - cy;
      if (nz * mz + ny * my < 0) { nz = -nz; ny = -ny; }
      const l = Math.hypot(ez, ey);
      appendMesh(b, { pos: [xa, p[1], p[0], xb, p[1], p[0], xb, q[1], q[0], xa, q[1], q[0]], uv: [xa, 0, xb, 0, xb, l, xa, l], idx: [0, 1, 2, 0, 2, 3] }, { facing: [0, ny, nz], rgb: o.rgb });
    }
  }

  // Box whose long axis runs along a sloped line in the (z, y) plane at fixed x span (parapets, rafters).
  function slopedBox(b, x0, x1, zA, yA, zB, yB, below, above, o = {}) {
    const dz = zB - zA, dy = yB - yA, len = Math.hypot(dz, dy), th = Math.atan2(dy, dz);
    const m = new THREE.Matrix4().makeRotationX(-th).setPosition(0, (yA + yB) / 2, (zA + zB) / 2);
    box(b, (x0 + x1) / 2, (above - below) / 2, 0, x1 - x0, above + below, len + (o.extra ?? 0), { m });
  }

  function appendGeometry(b, geo, m, rgb) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    const P = g.attributes.position.array, Nn = g.attributes.normal.array, U = g.attributes.uv ? g.attributes.uv.array : null;
    const n = P.length / 3, pos = new Array(n * 3), nor = new Array(n * 3), uv = new Array(n * 2), idx = [];
    if (m) _nm.getNormalMatrix(m);
    for (let k = 0; k < n; k++) {
      _v.set(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]); _n.set(Nn[k * 3], Nn[k * 3 + 1], Nn[k * 3 + 2]);
      if (m) { _v.applyMatrix4(m); _n.applyMatrix3(_nm).normalize(); }
      pos[k * 3] = _v.x; pos[k * 3 + 1] = _v.y; pos[k * 3 + 2] = _v.z; nor[k * 3] = _n.x; nor[k * 3 + 1] = _n.y; nor[k * 3 + 2] = _n.z;
      uv[k * 2] = U ? U[k * 2] : 0; uv[k * 2 + 1] = U ? U[k * 2 + 1] : 0;
    }
    const flip = m && m.determinant() < 0;
    for (let k = 0; k < n; k += 3) flip ? idx.push(k, k + 2, k + 1) : idx.push(k, k + 1, k + 2);
    appendMesh(b, { pos, nor, uv, idx }, { rgb });
    if (g !== geo) g.dispose();
    geo.dispose();
  }

  // ---------------------------------------------------------------- yin-yang tile pitch
  // Alternating rows: concave channel tiles (troughs) and convex cover tiles (caps) over the joints, laid in
  // courses down the slope; each course's lower lip stands proud of the next. Vectors as arrays.
  const v3 = (R, E, D, N, x, s, h) => [R[0] + E[0] * x + D[0] * s + N[0] * h, R[1] + E[1] * x + D[1] * s + N[1] * h, R[2] + E[2] * x + D[2] * s + N[2] * h];
  function tilePitch(bTile, o) {
    const { R, E, D, N, W, L } = o;
    const fine = !!o.fine;
    const nPer = Math.max(2, Math.round(W / (o.period ?? 0.28))), P = W / nPer;
    const capW = P * (fine ? 0.48 : 0.42), c25 = Math.cos(25 * DEG), rc = capW / (2 * c25), hc0 = -rc * Math.sin(25 * DEG);
    const dT = o.trough ?? (fine ? 0.06 : 0.045);
    const capAng = fine ? (QL ? [155, 130, 105, 90, 75, 50, 25] : [155, 115, 90, 65, 25]) : [155, 90, 25];
    const trF = fine && QL ? [0.2, 0.5, 0.8] : [0.5];
    const xs = [], hs = [], cs = [], capX = [];
    for (let k = 0; k <= nPer; k++) {
      const xc = k * P; capX.push(xc);
      for (const a of capAng) {
        const x = xc + rc * Math.cos(a * DEG); if (x < -1e-6 || x > W + 1e-6) continue;
        xs.push(Math.min(W, Math.max(0, x))); hs.push(hc0 + rc * Math.sin(a * DEG) * (fine ? 1.9 : 1.2)); cs.push(1);
      }
      if (k < nPer) {
        const xa = xc + rc * c25, xb = (k + 1) * P - rc * c25;
        for (const f of trF) { xs.push(xa + (xb - xa) * f); hs.push(-dT * 4 * f * (1 - f)); cs.push(0.8); }
      }
    }
    const lip = o.lip ?? 0.022;
    const rings = [[0, 0]];
    if (fine) {
      const nC = Math.max(2, Math.round(L / (QL ? 0.25 : 0.34))), C = L / nC, ramp = Math.min(0.035, C * 0.2);
      for (let k = 1; k <= nC; k++) { rings.push([k * C, lip]); if (k < nC) rings.push([k * C + ramp, 0]); }
    } else { rings.push([L * 0.5, 0], [L, 0]); }
    const lipEnd = rings[rings.length - 1][1];
    const top = gridData(xs.length - 1, rings.length - 1, (i, j) => {
      const s = rings[j][0], p = v3(R, E, D, N, xs[i], s, hs[i] + rings[j][1]);
      return [p[0], p[1], p[2], xs[i] + (o.u0 ?? 0), s, cs[i] * (s < 0.25 ? 0.8 : 1)];
    });
    appendMesh(bTile, top, { facing: N, stat: true });
    // eave end (tile thickness) facing down-slope
    const end = gridData(xs.length - 1, 1, (i, j) => {
      const p = v3(R, E, D, N, xs[i], L, j ? -0.045 : hs[i] + lipEnd);
      return [p[0], p[1], p[2], xs[i], j ? 0 : 0.05, 0.7];
    });
    appendMesh(bTile, end, { facing: D });
    // underside board
    if (o.bUnder) {
      const a = v3(R, E, D, N, -0.02, -0.02, -0.05), bb = v3(R, E, D, N, W + 0.02, -0.02, -0.05);
      const c = v3(R, E, D, N, W + 0.02, L, -0.05), d = v3(R, E, D, N, -0.02, L, -0.05);
      quad(o.bSoffit || o.bUnder, a, bb, c, d, { facing: [-N[0], -N[1], -N[2]] });
      // eave board and rafters on the overhang
      if (o.ov > 0) {
        const mB = new THREE.Matrix4().makeBasis(new THREE.Vector3(...E), new THREE.Vector3(...N), new THREE.Vector3(...D)).setPosition(...R);
        // fascia board on the eave, rafters under the soffit whose ends stand 4 cm proud of the board (they catch
        // the lantern light and give the eave its rhythm at 10-15 m)
        if (o.board !== false) box(o.bUnder, W / 2, -0.12, L - 0.05, W + 0.04, 0.17, 0.05, { m: mB });
        if (o.rafters !== false) for (let x = 0.22; x < W - 0.1; x += 0.46) box(o.bUnder, x, -0.11, L - o.ov / 2 + 0.02, 0.075, 0.11, o.ov + 0.04, { m: mB, ao: [0.75, 1] });
      }
    }
    // lime-mortar seams where each cover row beds onto the channel tiles: a light line on both sides of every row,
    // so the rows read at 10-15 m under weak night light (albedo contrast, not only relief)
    // round 4: a raised bead (3 cm proud, 4 cm wide) in light lime, so each row casts a highlight line even when the
    // pitch is seen at a grazing angle from the quay
    if (o.bMortar && fine) {
      const sw = 0.02, bSeam = o.bSeam || o.bMortar;
      for (const xc of capX) for (const sg of [-1, 1]) {
        const xm = xc + sg * rc * c25 * 0.98; if (xm < 0.03 || xm > W - 0.03) continue;
        const seam = gridData(2, rings.length - 1, (i, j) => {
          const x = xm + (i - 1) * sw, s = rings[j][0], p = v3(R, E, D, N, x, s, (i === 1 ? 0.034 : 0.004) + rings[j][1]);
          return [p[0], p[1], p[2], x, s, i === 1 ? 1 : 0.8];
        });
        appendMesh(bSeam, seam, { facing: N });
      }
    }
    // lime-mortar end discs on the cover-tile rows at the eave
    if (o.bMortar && fine) {
      for (const xc of capX) {
        if (xc < 0.05 || xc > W - 0.05) continue;
        const pos = [], uv = [], idx = [];
        const c = v3(R, E, D, N, xc, L + 0.004, lipEnd + hc0 + 0.004); pos.push(...c); uv.push(0, 0);
        for (let a = 15; a <= 165; a += 30) {
          const r = rc * 1.06, ca = Math.cos(a * DEG) * r, sa = Math.sin(a * DEG) * r;
          pos.push(c[0] + E[0] * ca + N[0] * sa, c[1] + E[1] * ca + N[1] * sa, c[2] + E[2] * ca + N[2] * sa); uv.push(ca, sa);
        }
        for (let k = 1; k < pos.length / 3 - 1; k++) idx.push(0, k, k + 1);
        appendMesh(o.bMortar, { pos, uv, idx }, { facing: D });
      }
    }
    return { eave: v3(R, E, D, N, 0, L, 0) };
  }

  const bMortar = B('ridgeMortar');
  const bTimber = B('timberDark');
  const bPlankD = B('plankWood', { tone: 0.3 });
  const bPlankL = B('plankWood', { tone: 0.65 });
  const bPlaster = B('plaster');
  const bQuay = B('quayStone');
  const bPave = B('stonePaving');
  const bDark = B('darkInterior', { kind: 'wall' }, { cast: false, noReflect: true });
  const bIntWood = B('darkInterior', { kind: 'wood' }, { cast: false, noReflect: true });
  // round 7: the far bank is lit (materials' farFacade: lit by the moon, sky and its own lanterns and shop fronts), not an
  // unlit silhouette; colour per piece in vertex rgb (linear albedo)
  const bFar = B('farFacade', null, { cast: false });
  const bBrick = B('brickGrey');
  const bFascia = B('fasciaRedGold');
  const bGreen = B('tileGlazedGreen');
  const bBark = B('barkMoss');
  const bWire = B('lanternFrame', null, { cast: false });
  const bBrass = B('brass', null, { cast: false, noReflect: true });
  const bPaper = B('paper', null, { cast: false, noReflect: true });
  const bJarA = B('glassJar', { tint: 0xc8903a }, { cast: false, noReflect: true });
  const bJarB = B('glassJar', { tint: 0x8fb89a }, { cast: false, noReflect: true });
  const bJarC = B('glassJar', { tint: 0xa8bccf }, { cast: false, noReflect: true });
  const jarStats = { identicalMax: 0, perShelf: [] };

  // Gable roof with ridge along x: front pitch faces +z. Returns height function of z.
  function gableRoof(o) {
    const a = o.a ?? 27 * DEG, t = Math.tan(a), ca = Math.cos(a), sa = Math.sin(a);
    const yR = o.yF + (o.zF - o.zR) * t, W = o.xb - o.xa;
    const tb = o.tileB, bM = o.bMortar || bMortar, bT = o.bTimber || bTimber;
    tilePitch(tb, { R: [o.xa, yR, o.zR], E: [1, 0, 0], D: [0, -sa, ca], N: [0, ca, sa], W, L: (o.zF - o.zR) / ca, fine: o.fineFront, bUnder: bT, bSoffit: o.bSoffit, bMortar: bM, bSeam: o.bSeam, ov: o.ovF / ca, rafters: true });
    tilePitch(tb, { R: [o.xb, yR, o.zR], E: [-1, 0, 0], D: [0, -sa, -ca], N: [0, ca, -sa], W, L: (o.zR - o.zB) / ca, fine: false, bUnder: bT, ov: 0 });
    // mortar ridge: straight, stepped section, raised end blocks
    const xm = (o.xa + o.xb) / 2;
    box(bM, xm, yR + 0.06, o.zR, W + 0.44, 0.26, 0.4, { ao: [0.8, 1] });
    box(bM, xm, yR + 0.24, o.zR, W + 0.44, 0.12, 0.26);
    // round 4: a light lime roll capping the ridge and a lime bead on its front edge, so the ridge reads as a capped
    // profile against the night sky rather than a dark slab
    if (o.bSeam) {
      cyl(o.bSeam, new THREE.Vector3(o.xa - 0.2, yR + 0.31, o.zR), new THREE.Vector3(o.xb + 0.2, yR + 0.31, o.zR), 0.085, 0.085, QL ? 10 : 8, { caps: true });
      box(o.bSeam, xm, yR + 0.12, o.zR + 0.205, W + 0.44, 0.05, 0.02);
    }
    for (const x of [o.xa - 0.12, o.xb + 0.12]) box(bM, x, yR + 0.42, o.zR, 0.28, 0.26, 0.32);
    return { yR, t, yAt: (z) => yR - Math.abs(z - o.zR) * t };
  }

  // Louvred shutter leaf: frame + tilted slats. Light leaks between the slats from a glow quad behind.
  // round 5: optional hinge matrix M (world = M * leaf), used for half-open leaves swung out from their jamb.
  function louvreLeaf(b, x0, x1, y0, y1, z, M) {
    const w = x1 - x0, xm = (x0 + x1) / 2, o = M ? { m: M } : {};
    box(b, x0 + 0.025, (y0 + y1) / 2, z, 0.05, y1 - y0, 0.04, o);
    box(b, x1 - 0.025, (y0 + y1) / 2, z, 0.05, y1 - y0, 0.04, o);
    box(b, xm, y0 + 0.03, z, w, 0.06, 0.04, o);
    box(b, xm, y1 - 0.03, z, w, 0.06, 0.04, o);
    box(b, xm, (y0 + y1) / 2, z, w, 0.05, 0.035, o);   // mid rail
    const step = 0.075, n = Math.floor((y1 - y0 - 0.1) / step);
    const rot = new THREE.Matrix4().makeRotationX(-38 * DEG);
    for (let k = 0; k < n; k++) {
      const y = y0 + 0.06 + step * (k + 0.5);
      const m = rot.clone().setPosition(xm, y, z);
      if (M) m.premultiply(M);
      box(b, 0, 0, 0, w - 0.1, 0.012, 0.07, { m });
    }
  }
  const hinge = (x, z, ang) => new THREE.Matrix4().makeTranslation(x, 0, z).multiply(new THREE.Matrix4().makeRotationY(ang)).multiply(new THREE.Matrix4().makeTranslation(-x, 0, -z));
  const shutteredUpper = new Set();
  // A window on a wall face at zF (facing +z): lime surround, warm glow, shutters (closed louvres or open leaves).
  function windowUnit(o) {
    const { x0, x1, y0, y1, zF } = o, w = x1 - x0, xm = (x0 + x1) / 2, h = y1 - y0;
    const bs = o.shutB || B(o.shut || 'shutterTeal');
    if (o.wall && y0 > 3.3) shutteredUpper.add(o.wall.id.replace(/-upper$/, ''));
    // lime surround, then a deep timber frame 9 cm proud of it: glass and shutters sit 5-9 cm back inside the frame,
    // a projecting sill and a small hood throw a line of shadow
    box(bPlaster, xm, y0 - 0.08, zF + 0.04, w + 0.34, 0.1, 0.1);
    box(bPlaster, xm, y1 + 0.1, zF + 0.03, w + 0.3, 0.14, 0.07);
    box(bPlaster, x0 - 0.1, (y0 + y1) / 2, zF + 0.02, 0.1, h + 0.1, 0.05);
    box(bPlaster, x1 + 0.1, (y0 + y1) / 2, zF + 0.02, 0.1, h + 0.1, 0.05);
    for (const xf of [x0 - 0.03, x1 + 0.03]) box(bTimber, xf, (y0 + y1) / 2, zF + 0.05, 0.07, h + 0.08, 0.1, { ao: [0.8, 1] });
    box(bTimber, xm, y1 + 0.02, zF + 0.05, w + 0.14, 0.07, 0.1);
    box(bTimber, xm, y0 - 0.025, zF + 0.07, w + 0.2, 0.05, 0.14);
    box(bMortar, xm, y1 + 0.2, zF + 0.09, w + 0.4, 0.06, 0.18, { ao: [0.75, 1] });
    const glow = o.glow ?? [1.6, 0.85, 0.38];
    quad(bGlow, [x0, y0, zF + 0.004], [x1, y0, zF + 0.004], [x1, y1, zF + 0.004], [x0, y1, zF + 0.004], { rgb: glow, facing: [0, 0, 1] });
    // window bars (timber) over the glow
    for (let k = 1; k < 4; k++) box(bTimber, x0 + (w * k) / 4, (y0 + y1) / 2, zF + 0.012, 0.025, h, 0.02);
    const lg = o.leafGap ?? 0.17;
    if (o.open) {
      // leaves folded open against the wall either side
      louvreLeaf(bs, x0 - lg - w / 2, x0 - lg, y0, y1, zF + 0.035);
      louvreLeaf(bs, x1 + lg, x1 + lg + w / 2, y0, y1, zF + 0.035);
    } else {
      // closed, or half-open (o.half = [left, right] swing in degrees, hinged on the outer jambs, swung outward)
      const hl = o.half ? o.half[0] * DEG : 0, hr = o.half ? o.half[1] * DEG : 0;
      louvreLeaf(bs, x0, xm - 0.005, y0, y1, zF + 0.04, hl ? hinge(x0, zF + 0.04, -hl) : undefined);
      louvreLeaf(bs, xm + 0.005, x1, y0, y1, zF + 0.04, hr ? hinge(x1, zF + 0.04, hr) : undefined);
      if (hl || hr) stats.halfOpenWindows = (stats.halfOpenWindows || 0) + 1;
    }
    lightHints.push({ kind: 'window', open: !!o.open, pos: new THREE.Vector3(xm, (y0 + y1) / 2, zF + 0.3), box: new THREE.Box3(new THREE.Vector3(x0, y0, zF - 0.1), new THREE.Vector3(x1, y1, zF + 0.05)) });
    // full footprint on the wall (surround, hood, open leaves) for the facadeQuadsOutside check
    const ext = o.open ? lg + w / 2 : 0.15;   // open leaves, or the lime surround (the wider hood sits above)
    if (o.wall) facadeRecs.push({ wall: o.wall, zF, x0: x0 - ext, x1: x1 + ext, y0: y0 - 0.13, y1: y1 + 0.23, facing: [0, 0, 1] });
  }
  // Every window / shutter / vent quad must lie inside its wall's free span (between the party walls, under the roof
  // line), face out with the wall and not overlap another window on the same wall (round-3 critic: a stray panel).
  const facadeRecs = [];
  function facadeCheck() {
    let bad = 0; const list = [];
    for (let i = 0; i < facadeRecs.length; i++) {
      const r = facadeRecs[i], W = r.wall;
      let why = '';
      if (r.x0 < W.x0 - 1e-6 || r.x1 > W.x1 + 1e-6 || r.y0 < W.y0 - 1e-6 || r.y1 > W.y1 + 1e-6) why = 'outside';
      if (Math.abs(r.zF - W.z) > 0.02 || r.facing[2] < 0.99) why = 'facing';
      for (let j = 0; j < i && !why; j++) {
        const q = facadeRecs[j];
        if (q.wall === W && r.x0 < q.x1 - 1e-6 && q.x0 < r.x1 - 1e-6 && r.y0 < q.y1 && q.y0 < r.y1) why = 'overlap';
      }
      if (why) { bad++; list.push(W.id + ':' + why + ':' + r.x0.toFixed(2) + '..' + r.x1.toFixed(2)); }
    }
    return { bad, list };
  }
  // Door eyes: a pair of round carved eyes on the lintel above a main door.
  function doorEyes(xc, y, zFace, spread = 0.3, r = 0.085) {
    for (const s of [-1, 1]) {
      const x = xc + s * spread;
      cyl(bFascia, new THREE.Vector3(x, y, zFace), new THREE.Vector3(x, y, zFace + 0.03), r, r * 0.96, 16, { caps: true });
      cyl(bTimber, new THREE.Vector3(x, y, zFace + 0.03), new THREE.Vector3(x, y, zFace + 0.042), r * 0.5, r * 0.42, 12, { caps: true });
      cyl(bBrass, new THREE.Vector3(x, y, zFace + 0.042), new THREE.Vector3(x, y, zFace + 0.048), r * 0.16, r * 0.12, 8, { caps: true });
      stats.doorEyeDiscs++;
    }
    stats.doorEyes++;
  }

  // ---------------------------------------------------------------- lantern registry (instanced later)
  const lanternItems = [];
  // Warm colours dominate (red, orange, yellow, warm white >= 80 %), a few cold ones as in the old town.
  const LCOL = { red: 0xc63a2e, orange: 0xe0702a, white: 0xffe2b0, yellow: 0xe8b13a, teal: 0x2f9a8a, pink: 0xd0457e };
  const WARM = new Set(['red', 'orange', 'white', 'yellow']);
  const lrng = stream('lanterns');
  function pickColor(bias) {
    const r = lrng();
    if (bias === 'red') return r < 0.75 ? 'red' : r < 0.9 ? 'orange' : 'yellow';
    if (bias === 'tree') return r < 0.55 ? 'red' : r < 0.8 ? 'orange' : 'yellow';   // no white specks in the crown
    return r < 0.36 ? 'red' : r < 0.54 ? 'orange' : r < 0.74 ? 'white' : r < 0.9 ? 'yellow' : r < 0.95 ? 'teal' : 'pink';
  }
  function addLantern(pivot, o = {}) {
    const shape = o.shape ?? (lrng() < 0.62 ? 'round' : 'long');
    lanternItems.push({
      pivot: pivot.clone(), shape, color: o.color ?? pickColor(o.bias), scale: o.scale ?? (0.85 + lrng() * 0.3),
      yaw: lrng() * TAU, group: o.group ?? 'eave', swayGain: o.swayGain ?? 1,
    });
  }
  // Drawn supports a lantern may hang from (polylines along beams, wires, branches). After every lantern is placed,
  // a cord is drawn from the nearest support point up to each lantern's pivot; check() counts lanterns > 1.5 m away.
  const supports = [], wires = [];
  const addSupport = (pts) => { if (pts.length > 1) supports.push(pts.map((p) => p.clone())); };
  const _sa = new THREE.Vector3(), _sb = new THREE.Vector3(), _sq = new THREE.Vector3();
  function nearestSupport(p, out) {
    let best = Infinity;
    for (const pl of supports) for (let k = 0; k < pl.length - 1; k++) {
      _sa.copy(pl[k]); _sb.subVectors(pl[k + 1], pl[k]);
      const l2 = _sb.lengthSq(), t = l2 > 0 ? Math.min(1, Math.max(0, _sq.subVectors(p, _sa).dot(_sb) / l2)) : 0;
      _sq.copy(_sa).addScaledVector(_sb, t);
      const d = _sq.distanceTo(p); if (d < best) { best = d; out.copy(_sq); }
    }
    return best;
  }
  const catenary = (a, b, sag, n = 16) => { const pts = []; for (let i = 0; i <= n; i++) { const t = i / n, p = a.clone().lerp(b, t); p.y -= sag * 4 * t * (1 - t); pts.push(p); } return pts; };
  // Wires and cords: thin, dark, with a faint warm self-light so they read against the night sky (lantern-lit).
  // round 7: the wires are not light sources: the warm lift is down to 0.3 (0.043 linear, under the 0.05 self-lit line);
  // the eave point lights and the lanterns' glow behind them still pick them out
  const wireMat = new THREE.MeshStandardMaterial({ color: 0x241a12, roughness: 0.55, emissive: 0x6a4020, emissiveIntensity: 0.3 });
  wireMat.name = 'town-wire'; ownedMats.add(wireMat);
  const bCord = B('wire', null, { mat: wireMat, cast: false });

  // ---------------------------------------------------------------- houses
  const ZF = -4, WT = 0.22, FL = 0.15, Z_RIDGE = -7.2, Z_BACK = -10.55;
  const eaveLines = [], flapAnchors = [], eavePts = [];
  let shopInfo = null;

  function buildHouse(h) {
    const wb = bWall(h.age, h.eave), x0 = h.x0, x1 = h.x1, w = x1 - x0, xm = (x0 + x1) / 2, hero = !h.lite;
    const tileB = B(h.tile, { ribs: false });
    const zE = ZF + h.ov;
    const roof = gableRoof({ xa: x0 + WT, xb: x1 - WT, zF: zE, zR: Z_RIDGE, zB: Z_BACK, yF: h.eave, a: h.pitch, tileB, fineFront: hero || QL >= 2, ovF: h.ov, bSoffit: hero ? bPlankL : undefined, bSeam: bPlaster });
    const yTopF = roof.yAt(ZF) - 0.05, yTopB = roof.yAt(-10) - 0.05;
    // party / gable walls (pentagons) and parapets with mortar coping over the roof line
    for (const [a, b] of [[x0, x0 + WT], [x1 - WT, x1]]) {
      prismX(wb, a, b, [[ZF, 0], [ZF, yTopF], [Z_RIDGE, roof.yR - 0.05], [-10, yTopB], [-10, 0]]);
      const yF = roof.yAt(zE), yB = roof.yAt(Z_BACK);
      const ph = hero ? 0.3 : 0.2;   // parapet height over the tiles
      slopedBox(wb, a, b, zE, yF, Z_RIDGE, roof.yR, 0.14, ph, { extra: 0.1 });
      slopedBox(wb, a, b, Z_RIDGE, roof.yR, Z_BACK, yB, 0.14, ph, { extra: 0.1 });
      slopedBox(bMortar, a - 0.05, b + 0.05, zE - 0.02, yF + ph, Z_RIDGE, roof.yR + ph, 0.0, 0.07, { extra: 0.2 });
      slopedBox(bMortar, a - 0.05, b + 0.05, Z_RIDGE, roof.yR + ph, Z_BACK + 0.02, yB + ph, 0.0, 0.07, { extra: 0.2 });
      // gable end block where the parapet meets the eave
      box(bMortar, (a + b) / 2, yF + ph * 0.5, zE + 0.02, b - a + 0.14, ph + 0.18, 0.16, { ao: [0.8, 1] });
      // plinth: damp darker foot band
      box(bPlaster, (a + b) / 2, 0.2, ZF + 0.02, b - a + 0.02, 0.4, 0.04, { ao: [0.6, 0.85] });
    }
    box(wb, xm, yTopB / 2, -10 + WT / 2, w - 2 * WT, yTopB, WT, { skip: 'ny' });
    eaveLines.push({ a: new THREE.Vector3(x0 + WT, h.eave - 0.05, zE), b: new THREE.Vector3(x1 - WT, h.eave - 0.05, zE), kind: 'roof' });

    // front: piers, lintel, upper wall
    const xo0 = x0 + WT + 0.2, xo1 = x1 - WT - 0.2, wo = xo1 - xo0;
    const upperTop = h.balcony ? 3.3 : yTopF;
    box(wb, x0 + WT + 0.1, upperTop / 2, ZF - WT / 2, 0.2, upperTop, WT, { skip: 'ny', ao: [0.7, 1] });
    box(wb, x1 - WT - 0.1, upperTop / 2, ZF - WT / 2, 0.2, upperTop, WT, { skip: 'ny', ao: [0.7, 1] });
    box(wb, xm, (2.82 + upperTop) / 2, ZF - WT / 2, wo, upperTop - 2.82, WT, { skip: 'ny' });
    box(bTimber, xm, 2.71, ZF + 0.03, wo + 0.12, 0.22, 0.2);
    box(bQuay, xm, FL / 2, ZF + 0.16, wo + 0.1, FL, 0.34, { ao: [0.7, 1] });

    // pentroof: low tiled roof over the shop front, eave beam, struts
    const pa = 20 * DEG, pRun = 1.4, pY0 = h.balcony ? 3.2 : 3.16, pY1 = pY0 - pRun * Math.tan(pa);
    const pca = Math.cos(pa), psa = Math.sin(pa);
    tilePitch(B(h.pentTile || h.tile, { ribs: false }), { R: [x0 + WT + 0.02, pY0, ZF + 0.02], E: [1, 0, 0], D: [0, -psa, pca], N: [0, pca, psa], W: w - 2 * WT - 0.04, L: pRun / pca, fine: hero, bUnder: bTimber, bSoffit: hero ? bPlankL : undefined, bMortar, bSeam: bPlaster, ov: pRun / pca, rafters: true, board: true });
    if (!h.balcony) box(bMortar, xm, pY0 + 0.07, ZF + 0.05, w - 2 * WT, 0.12, 0.1);
    const zPE = ZF + pRun - 0.08, yPB = pY1 - 0.08;
    box(bTimber, xm, yPB, zPE, w - 2 * WT - 0.1, 0.12, 0.1);
    for (const x of [xo0 + 0.05, xo1 - 0.05]) slopedBox(bTimber, x - 0.03, x + 0.03, ZF + 0.02, 2.35, zPE, yPB - 0.03, 0.03, 0.03);
    eaveLines.push({ a: new THREE.Vector3(x0 + WT, pY1 - 0.04, ZF + pRun), b: new THREE.Vector3(x1 - WT, pY1 - 0.04, ZF + pRun), kind: 'pentroof' });
    for (let x = x0 + WT + 0.3; x < x1 - WT; x += 0.9) eavePts.push(new THREE.Vector3(x, pY1 - 0.04, ZF + pRun));

    const rail = { y: yPB - 0.06, z: zPE, x0: xo0, x1: xo1, pY0, tan: Math.tan(pa) };
    const door = { x0: xo0 + wo * (h.doorAt ?? 0.5) - 0.7, w: 1.4 };
    door.x0 = Math.max(xo0, Math.min(xo1 - door.w, door.x0));
    addSupport([new THREE.Vector3(x0 + WT + 0.05, rail.y, zPE), new THREE.Vector3(x1 - WT - 0.05, rail.y, zPE)]);
    if (h.kind === 'shop') { shopInfo = buildShopFront(h, xo0, xo1, roof, wb, rail); frontSigs.push({ id: h.id, sig: 'lanterns|jars|counter' }); }
    else if (hero) buildOpenFront(h, xo0, xo1, wb);
    else buildPlainFront(h, xo0, xo1, door, wb);

    // upper floor windows: count, width and an optional projecting balcony vary per house
    const wall = { id: h.id, x0: x0 + WT, x1: x1 - WT, y0: 0, y1: yTopF, z: ZF };
    if (h.floors === 2 && !h.balcony) {
      // round 4: three windows are narrower (0.5 m) with a tighter leaf gap so the open middle pair of leaves no
      // longer lies over the closed neighbours; h.upperAt places windows by fraction of the front (edge house)
      const n = h.upperN ?? (w > 4.5 ? 2 : 1), ww = h.upperW ?? (n === 1 ? Math.min(1.7, wo - 0.4) : n === 2 ? 0.95 : 0.5);
      const y0w = h.upperBalcony ? 3.62 : 3.75;
      for (let k = 0; k < n; k++) {
        const cx = h.upperAt ? xo0 + wo * h.upperAt[k] : n === 1 ? xm : xo0 + wo * (k + 0.5) / n;
        const open = h.upperOpen ? !!h.upperOpen[k] : n === 1 ? !!h.openUpper : (k % 2 === 1) !== !!h.flipOpen;
        windowUnit({ x0: cx - ww / 2, x1: cx + ww / 2, y0: y0w, y1: Math.min(yTopF - 0.45, 4.95), zF: ZF, shut: h.shut, shutB: h.shutWood ? bPlankD : undefined, open, half: h.half ? h.half[k % h.half.length] : null, glow: [1.3, 0.72, 0.32], leafGap: h.leafGap ?? (n >= 3 ? 0.12 : 0.17), wall });
      }
      if (h.upperBalcony) {
        // narrow wooden balcony over the pentroof, on two brackets, with a railing
        const by = 3.48, bd = 0.62, bx0 = x0 + WT + 0.12, bx1 = x1 - WT - 0.12, bw = bx1 - bx0, bzc = ZF + bd / 2;
        box(bTimber, xm, by, bzc, bw, 0.08, bd);
        for (const x of [bx0 + 0.15, bx1 - 0.15]) slopedBox(bTimber, x - 0.03, x + 0.03, ZF + 0.02, 3.27, ZF + bd - 0.08, by - 0.05, 0.03, 0.03);
        const ry = by + 0.9, rz = ZF + bd - 0.04;
        box(bTimber, xm, ry, rz, bw, 0.06, 0.07);
        box(bTimber, xm, by + 0.1, rz, bw, 0.05, 0.05);
        for (const x of [bx0 + 0.03, bx1 - 0.03]) { box(bTimber, x, (by + ry) / 2, rz, 0.06, ry - by, 0.06); box(bTimber, x, (by + ry) / 2, ZF + 0.05, 0.06, ry - by, 0.06); box(bTimber, x, ry, (ZF + rz) / 2, 0.05, 0.05, rz - ZF); }
        for (let x = bx0 + 0.13; x < bx1 - 0.05; x += 0.13) box(bTimber, x, by + 0.47, rz, 0.024, 0.72, 0.024);
      }
    } else if (h.floors === 1 && yTopF - 3.5 > 0.55) {
      // low upper band: a horizontal vent window with timber bars
      const y0 = 3.5, y1 = Math.min(yTopF - 0.15, 3.95), ww = Math.min(1.4, wo * 0.45);
      const xm = h.ventAt != null ? xo0 + wo * h.ventAt : (x0 + x1) / 2;
      facadeRecs.push({ wall, zF: ZF, x0: xm - ww / 2 - 0.08, x1: xm + ww / 2 + 0.08, y0: y0 - 0.08, y1: y1 + 0.09, facing: [0, 0, 1] });
      quad(bGlow, [xm - ww / 2, y0, ZF + 0.004], [xm + ww / 2, y0, ZF + 0.004], [xm + ww / 2, y1, ZF + 0.004], [xm - ww / 2, y1, ZF + 0.004], { rgb: [0.7, 0.38, 0.16], facing: [0, 0, 1] });
      for (let x = xm - ww / 2 + 0.06; x < xm + ww / 2; x += 0.11) box(bTimber, x, (y0 + y1) / 2, ZF + 0.02, 0.035, y1 - y0, 0.035);
      box(bPlaster, xm, y1 + 0.05, ZF + 0.02, ww + 0.16, 0.08, 0.05);
      box(bPlaster, xm, y0 - 0.04, ZF + 0.02, ww + 0.16, 0.08, 0.06);
    }
    // back block (second, lower roof behind the courtyard)
    if (hero) {
      const zb0 = -11.2, zb1 = -16, zbR = -13.6, yEb = h.eave - 0.5;
      const back = { noReflect: true, cast: false };
      const rb = gableRoof({ xa: x0 + 0.05, xb: x1 - 0.05, zF: zb0 + 0.45, zR: zbR, zB: zb1 - 0.45, yF: yEb, a: h.pitch, tileB: B(h.tile, { ribs: false, plot: 'back' }, back), fineFront: false, ovF: 0.45, bMortar: B('ridgeMortar', { plot: 'back' }, back), bTimber: B('timberDark', { plot: 'back' }, back) });
      const yt = rb.yAt(zb0) - 0.05;
      prismX(bWall(h.age, h.eave, true), x0 + 0.1, x1 - 0.1, [[zb0, 0], [zb0, yt], [zbR, rb.yR - 0.05], [zb1, yt], [zb1, 0]]);
    }
    colliders.push({ name: h.id, box: new THREE.Box3(new THREE.Vector3(x0, 0, -10), new THREE.Vector3(x1, roof.yR + 0.3, ZF)) });
    return { roof, rail, yTopF };
  }

  // An open, lit shop front (hero neighbours): timber posts, plank shutters folded flat against the jambs, a warm room,
  // a stock beam with lanterns, door eyes. Each house sells its own goods with its own shelving and table layout
  // (tea, cloth bolts, ceramics, a tailor), so no two fronts repeat; frontSigs records the layout for check().
  const frontSigs = [];
  const rgbBox = (x, y, z, w, hh, d, c) => box(bGlow, x, y, z, w, hh, d, { rgb: c });
  const rgbLathe = (prof, seg, m, c) => appendMesh(bGlow, latheData(prof, seg, { m }), { rgb: c });
  function buildOpenFront(h, xo0, xo1, wb) {
    const top = 2.6, zB = -7.2, wo = xo1 - xo0, xm = (xo0 + xo1) / 2;
    const gr = stream('front-' + h.id);
    const nBay = wo > 3.4 ? 3 : 2;
    for (let k = 0; k <= nBay; k++) box(bTimber, lerp(xo0 + 0.05, xo1 - 0.05, k / nBay), (FL + top) / 2, ZF - 0.08, 0.1, top - FL, 0.12);
    for (const [xj, s] of [[xo0 + 0.12, 1], [xo1 - 0.12, -1]]) {
      const nB = 3 + Math.floor(gr() * 2);
      for (let k = 0; k < nB; k++) box(k % 2 ? bPlankL : bPlankD, xj + s * (0.02 + k * 0.042), (FL + top - 0.04) / 2, ZF - 0.46, 0.035, top - FL - 0.08, 0.52);
    }
    const ix0 = xo0 - 0.15, ix1 = xo1 + 0.15, iy1 = 2.9, zf = ZF - 0.12;
    const warm = h.glow ?? [1.45, 0.8, 0.38], g = (f) => warm.map((c) => c * f);
    const cq = (a, b, c, d) => [...g(a), ...g(b), ...g(c), ...g(d)];
    quad(bGlow, [ix0, FL, zB], [ix1, FL, zB], [ix1, iy1, zB], [ix0, iy1, zB], { facing: [0, 0, 1], col: cq(0.42, 0.42, 1, 1) });
    quad(bGlow, [ix0, FL, zf], [ix0, FL, zB], [ix0, iy1, zB], [ix0, iy1, zf], { facing: [1, 0, 0], col: cq(0.1, 0.28, 0.62, 0.22) });
    quad(bGlow, [ix1, FL, zB], [ix1, FL, zf], [ix1, iy1, zf], [ix1, iy1, zB], { facing: [-1, 0, 0], col: cq(0.28, 0.1, 0.22, 0.62) });
    quad(bGlow, [ix0, FL + 0.002, zB], [ix1, FL + 0.002, zB], [ix1, FL + 0.002, zf], [ix0, FL + 0.002, zf], { facing: [0, 1, 0], col: cq(0.3, 0.3, 0.14, 0.14) });
    quad(bIntWood, [ix0, iy1, zf], [ix1, iy1, zf], [ix1, iy1, zB], [ix0, iy1, zB], { facing: [0, -1, 0] });
    // inner beam behind the lintel; stock lanterns hang from it (count per trade)
    const beamZ = ZF - 0.55, beamY = 2.78;
    box(bIntWood, xm, beamY, beamZ, ix1 - ix0, 0.12, 0.12);
    addSupport([new THREE.Vector3(ix0, beamY - 0.06, beamZ), new THREE.Vector3(ix1, beamY - 0.06, beamZ)]);
    const nL = { tea: 1, cloth: 2, ceramics: 2, tailor: 3 }[h.goods] ?? 2;
    for (let k = 0; k < nL; k++) addLantern(new THREE.Vector3(lerp(xo0 + 0.6, xo1 - 0.6, nL === 1 ? 0.3 : k / (nL - 1)), beamY - 0.06, beamZ), { group: 'interior', swayGain: 0.2, scale: 0.75 + gr() * 0.2 });
    const PAL = [[0.85, 0.16, 0.12], [0.18, 0.32, 0.75], [0.95, 0.68, 0.18], [0.14, 0.5, 0.36], [0.8, 0.38, 0.55], [0.9, 0.85, 0.7]];
    const pc = (f) => PAL[Math.floor(gr() * PAL.length)].map((v) => v * f);
    const sx0 = ix0 + 0.25, sx1 = ix1 - 0.25, sz = zB + 0.2;
    const tz = ZF - 1.1;
    const legs = (tx, ty, tzz, tw, td, b = bIntWood) => { for (const s of [-1, 1]) for (const t of [-1, 1]) box(b, tx + s * (tw / 2 - 0.05), ty / 2, tzz + t * (td / 2 - 0.05), 0.05, ty, 0.05); };
    let table = '', shelf = '';
    if (h.goods === 'tea') {
      // tea merchant: four narrow shelves of tins (brass and painted), sacks on the floor, a low tasting table with a
      // teapot and cups between two stools; the family altar high on the back wall
      shelf = 'tins4'; table = 'low-square';
      for (const y of [0.7, 1.12, 1.54]) {
        box(bIntWood, (sx0 + sx1) / 2, y, sz - 0.05, sx1 - sx0, 0.035, 0.26);
        for (let x = sx0 + 0.08; x < sx1 - 0.14;) {
          const r = 0.045 + gr() * 0.03, th = 0.12 + gr() * 0.1;
          if (gr() < 0.45) cyl(bBrass, new THREE.Vector3(x + r, y + 0.018, sz - 0.05), new THREE.Vector3(x + r, y + 0.018 + th, sz - 0.05), r, r, 10, { caps: true });
          else rgbBox(x + r, y + 0.018 + th / 2, sz - 0.05, 2 * r, th, 2 * r, pc(0.5 + gr() * 0.2));
          x += 2 * r + 0.03 + gr() * 0.04;
        }
      }
      box(bIntWood, xm, 2.1, zB + 0.25, 1.2, 0.06, 0.4);
      quad(bGlow, [xm - 0.5, 2.15, zB + 0.012], [xm + 0.5, 2.15, zB + 0.012], [xm + 0.5, 2.7, zB + 0.012], [xm - 0.5, 2.7, zB + 0.012], { rgb: [1.6, 0.34, 0.16], facing: [0, 0, 1] });
      for (let k = 0; k < 4; k++) { const x = ix0 + 0.35 + k * 0.42, rr = 0.17 + gr() * 0.05, hh = 0.42 + gr() * 0.15; rgbLathe([[0, 0], [rr, 0.02], [rr * 1.05, hh * 0.6], [rr * 0.7, hh], [0, hh + 0.02]], 9, new THREE.Matrix4().makeTranslation(x, FL, zB + 0.75 + (k % 2) * 0.3), [0.34, 0.27, 0.15]); }
      const tx = lerp(xo0 + 0.7, xo1 - 0.7, h.tableAt ?? 0.5), tw = 0.8;
      box(bIntWood, tx, 0.46, tz - 0.2, tw, 0.05, tw); legs(tx, 0.44, tz - 0.2, tw, tw);
      lathe(bPlaster, [[0, 0], [0.07, 0.005], [0.085, 0.05], [0.06, 0.1], [0.02, 0.12], [0, 0.13]], 12, { m: new THREE.Matrix4().makeTranslation(tx, 0.485, tz - 0.2) });
      for (let k = 0; k < 4; k++) { const a = k * 1.4 + 0.4; lathe(bPlaster, [[0, 0], [0.025, 0], [0.035, 0.045], [0, 0.045]], 8, { m: new THREE.Matrix4().makeTranslation(tx + Math.cos(a) * 0.24, 0.485, tz - 0.2 + Math.sin(a) * 0.24) }); }
      for (const s of [-1, 1]) { box(bIntWood, tx + s * 0.75, 0.3, tz - 0.2, 0.36, 0.04, 0.36); legs(tx + s * 0.75, 0.28, tz - 0.2, 0.36, 0.36); }
    } else if (h.goods === 'cloth') {
      // cloth merchant: a grid of cubbies on the back wall, each holding bolts seen end-on in one colour; folded
      // lengths on a long cutting table across the room; silk lengths hanging from a side rail
      shelf = 'cubbies'; table = 'long-cutting';
      const cols = 4, rows = 4, cw = (sx1 - sx0) / cols, ch = 0.42, y0 = 0.55;
      for (let r = 0; r <= rows; r++) box(bIntWood, (sx0 + sx1) / 2, y0 + r * ch, sz, sx1 - sx0, 0.03, 0.34);
      for (let c = 0; c <= cols; c++) box(bIntWood, sx0 + c * cw, y0 + rows * ch / 2, sz, 0.03, rows * ch, 0.34);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const col = pc(0.45 + gr() * 0.25), nb = 2 + Math.floor(gr() * 3);
        for (let k = 0; k < nb; k++) { const bw = (cw - 0.06) / nb; rgbBox(sx0 + c * cw + 0.03 + bw * (k + 0.5), y0 + r * ch + 0.03 + (ch - 0.08) / 2, sz + 0.02, bw - 0.015, ch - 0.1, 0.3, col.map((v) => v * (0.85 + 0.3 * gr()))); }
      }
      const tw = Math.min(2.4, wo * 0.75), tx = xm;
      box(bIntWood, tx, 0.82, tz, tw, 0.05, 0.6); legs(tx, 0.8, tz, tw, 0.6);
      for (let x = tx - tw / 2 + 0.2; x < tx + tw / 2 - 0.2; x += 0.34 + gr() * 0.1) { const n = 2 + Math.floor(gr() * 4), c = pc(0.4 + gr() * 0.25); for (let k = 0; k < n; k++) rgbBox(x, 0.865 + k * 0.045, tz + (gr() - 0.5) * 0.1, 0.28, 0.04, 0.4, c.map((v) => v * (0.8 + 0.4 * gr()))); }
      box(bIntWood, ix1 - 0.12, 2.2, (zf + zB) / 2, 0.04, 0.04, (zf - zB) * 0.8);
      for (let z = zB + 0.6; z < zf - 0.5; z += 0.32) { const c = pc(0.55 + gr() * 0.2), ln = 1.0 + gr() * 0.6; quad(bGlow, [ix1 - 0.12, 2.2 - ln, z - 0.12], [ix1 - 0.12, 2.2 - ln, z + 0.12], [ix1 - 0.12, 2.18, z + 0.12], [ix1 - 0.12, 2.18, z - 0.12], { rgb: c, facing: [-1, 0, 0] }); }
    } else if (h.goods === 'ceramics') {
      // potter's shop: two deep shelves of pots and bowls in silhouette, big glazed jars standing on the floor, a
      // small display table to one side with a stack of bowls and a vase
      shelf = 'pots2'; table = 'small-side';
      for (const y of [1.1, 1.85]) {
        box(bIntWood, (sx0 + sx1) / 2, y, sz, sx1 - sx0, 0.05, 0.4);
        for (let x = sx0 + 0.06; x < sx1 - 0.2;) {
          const iw = 0.14 + gr() * 0.24, ih = 0.14 + gr() * 0.34; if (x + iw > sx1 - 0.04) break;
          const r = iw / 2, m = new THREE.Matrix4().makeTranslation(x + r, y + 0.025, sz);
          lathe(gr() < 0.5 ? bIntWood : bPlaster, [[0, 0], [r * 0.6, 0], [r, ih * 0.45], [r * 0.7, ih * 0.85], [r * 0.45, ih], [0, ih]], 10, { m });
          x += iw + 0.04 + gr() * 0.06;
        }
      }
      const glaze = [[0.12, 0.3, 0.32], [0.42, 0.16, 0.08], [0.36, 0.33, 0.24]];
      for (let k = 0; k < 5; k++) { const x = lerp(ix0 + 0.4, ix1 - 0.4, k / 4) + (gr() - 0.5) * 0.15, rr = 0.16 + gr() * 0.1, hh = 0.45 + gr() * 0.3; rgbLathe([[0, 0], [rr * 0.6, 0], [rr, hh * 0.4], [rr * 0.85, hh * 0.8], [rr * 0.45, hh * 0.95], [rr * 0.5, hh], [0, hh]], 12, new THREE.Matrix4().makeTranslation(x, FL, zB + 0.85 + gr() * 0.3), glaze[k % 3]); }
      const tw = 0.9, tx = lerp(xo0 + 0.6, xo1 - 0.6, h.tableAt ?? 0.2);
      box(bIntWood, tx, 0.9, tz - 0.3, tw, 0.05, 0.55); legs(tx, 0.88, tz - 0.3, tw, 0.55);
      for (let k = 0; k < 4; k++) lathe(bPlaster, [[0, 0], [0.05, 0], [0.11, 0.06], [0, 0.06]], 12, { m: new THREE.Matrix4().makeTranslation(tx - 0.2, 0.925 + k * 0.035, tz - 0.3) });
      lathe(bPlaster, [[0, 0], [0.05, 0], [0.08, 0.12], [0.03, 0.26], [0.05, 0.32], [0, 0.32]], 12, { m: new THREE.Matrix4().makeTranslation(tx + 0.22, 0.925, tz - 0.3) });
    } else if (h.goods === 'tailor') {
      // tailor: finished ao dai hanging on a rail along the back wall, two dress forms wearing pinned cloth, a
      // cutting table against the left wall with a fabric sheet, a sewing machine by the right post
      shelf = 'garment-rail'; table = 'wall-cutting';
      const ry = 2.25;
      box(bIntWood, (sx0 + sx1) / 2, ry, zB + 0.35, sx1 - sx0, 0.035, 0.035);
      for (let x = sx0 + 0.15; x < sx1 - 0.1; x += 0.22 + gr() * 0.06) {
        const c = pc(0.5 + gr() * 0.25), ln = 1.15 + gr() * 0.25;
        quad(bGlow, [x - 0.1, ry - 0.42, zB + 0.36], [x + 0.1, ry - 0.42, zB + 0.36], [x + 0.08, ry - 0.04, zB + 0.36], [x - 0.08, ry - 0.04, zB + 0.36], { rgb: c, facing: [0, 0, 1] });
        quad(bGlow, [x - 0.09, ry - ln, zB + 0.355], [x + 0.09, ry - ln, zB + 0.355], [x + 0.1, ry - 0.42, zB + 0.355], [x - 0.1, ry - 0.42, zB + 0.355], { rgb: c.map((v) => v * 0.85), facing: [0, 0, 1] });
      }
      for (const [fx, fz] of [[lerp(ix0, ix1, 0.36), zB + 1.4], [lerp(ix0, ix1, 0.62), zB + 1.75]]) {
        cyl(bIntWood, new THREE.Vector3(fx, FL, fz), new THREE.Vector3(fx, 1.0, fz), 0.02, 0.02, 6);
        box(bIntWood, fx, FL + 0.02, fz, 0.36, 0.04, 0.36);
        rgbLathe([[0.0, 0.98], [0.15, 1.0], [0.13, 1.18], [0.11, 1.3], [0.16, 1.48], [0.07, 1.56], [0.03, 1.6], [0, 1.62]], 12, new THREE.Matrix4().makeTranslation(fx, 0, fz), pc(0.55));
      }
      box(bIntWood, ix0 + 0.4, 0.86, (zf + zB) / 2, 0.7, 0.05, 1.5); legs(ix0 + 0.4, 0.84, (zf + zB) / 2, 0.7, 1.5);
      rgbBox(ix0 + 0.42, 0.89, (zf + zB) / 2 + 0.1, 0.55, 0.01, 1.0, pc(0.45));
      const mx = xo1 - 0.55, mz = tz - 0.1;
      box(bIntWood, mx, 0.74, mz, 0.6, 0.04, 0.45); legs(mx, 0.72, mz, 0.6, 0.45);
      box(bIntWood, mx, 0.8, mz, 0.36, 0.08, 0.16); box(bIntWood, mx - 0.14, 0.92, mz, 0.08, 0.2, 0.12); box(bIntWood, mx + 0.02, 1.0, mz, 0.36, 0.06, 0.1);
      cyl(bBrass, new THREE.Vector3(mx + 0.2, 0.96, mz - 0.06), new THREE.Vector3(mx + 0.2, 0.96, mz + 0.06), 0.05, 0.05, 10, { caps: true });
    }
    doorEyes(xm, 2.71, ZF + 0.13);
    frontSigs.push({ id: h.id, sig: `${h.goods}|${shelf}|${table}|${nL}` });
    lightHints.push({ kind: 'interior', pos: new THREE.Vector3(xm, 2.3, -5.2), open: true });
  }

  // A plain shop front: closed plank panels either side, an open door with warm interior and door eyes.
  // Variants (filler houses): 0 one door with the altar, 1 shut but for a narrow lit gap, 2 a wide door onto a shelf of
  // goods, 3 a narrow door with a red lamp; door frames stand 6 cm proud of the plank panels.
  function buildPlainFront(h, xo0, xo1, door, wb) {
    const v = h.variant ?? 0, zP = ZF - 0.06, top = 2.6;
    if (v === 1) { door.w = 0.55; } else if (v === 2) { door.w = Math.min(2.3, xo1 - xo0 - 0.4); door.x0 = (xo0 + xo1) / 2 - door.w / 2; } else if (v === 3) { door.w = 0.95; }
    door.x0 = Math.max(xo0, Math.min(xo1 - door.w, door.x0));
    const d0 = door.x0, d1 = door.x0 + door.w;
    for (const xf of [d0 - 0.035, d1 + 0.035]) box(bTimber, xf, (FL + top) / 2, ZF, 0.07, top - FL, 0.1);
    box(bTimber, (d0 + d1) / 2, top + 0.03, ZF, door.w + 0.14, 0.07, 0.1);
    frontSigs.push({ id: h.id, sig: 'plain|' + v });
    if (d0 - xo0 > 0.05) box(bPlankD, (xo0 + d0) / 2, (FL + top) / 2, zP, d0 - xo0, top - FL, 0.05);
    if (xo1 - d1 > 0.05) box(bPlankD, (d1 + xo1) / 2, (FL + top) / 2, zP, xo1 - d1, top - FL, 0.05);
    // folding panels on the open door part, swung inward
    for (const [hx, s] of [[d0, 1], [d1, -1]]) {
      const m = new THREE.Matrix4().makeRotationY(s * 72 * DEG).setPosition(hx, 0, zP);
      box(bPlankL, s * 0.3, (FL + top) / 2, 0, 0.6, top - FL - 0.05, 0.04, { m });
    }
    // shallow interior
    const zB = -6.6, x0 = xo0 - 0.15, x1 = xo1 + 0.15;
    quad(bDark, [x0, FL, zB], [x1, FL, zB], [x1, 2.75, zB], [x0, 2.75, zB], { facing: [0, 0, 1] });
    quad(bDark, [x0, FL, ZF - 0.08], [x0, FL, zB], [x0, 2.75, zB], [x0, 2.75, ZF - 0.08], { facing: [1, 0, 0] });
    quad(bDark, [x1, FL, zB], [x1, FL, ZF - 0.08], [x1, 2.75, ZF - 0.08], [x1, 2.75, zB], { facing: [-1, 0, 0] });
    quad(bDark, [x0, 2.75, ZF - 0.08], [x1, 2.75, ZF - 0.08], [x1, 2.75, zB], [x0, 2.75, zB], { facing: [0, -1, 0] });
    quad(bIntWood, [x0, FL + 0.001, zB], [x1, FL + 0.001, zB], [x1, FL + 0.001, ZF - 0.08], [x0, FL + 0.001, ZF - 0.08], { facing: [0, 1, 0] });
    // back wall by variant: altar with a red glow, a plain lamp patch, a shelf of goods, or a red lamp
    const ax = (d0 + d1) / 2;
    if (v === 0 || v === 3) {
      box(bIntWood, ax, 1.55, zB + 0.2, 1.2, 0.06, 0.4);
      quad(bGlow, [ax - 0.5, 1.6, zB + 0.01], [ax + 0.5, 1.6, zB + 0.01], [ax + 0.5, 2.2, zB + 0.01], [ax - 0.5, 2.2, zB + 0.01], { rgb: v ? [1.1, 0.22, 0.12] : [1.4, 0.32, 0.16], facing: [0, 0, 1] });
    }
    if (v === 2) for (const y of [0.9, 1.5]) { box(bIntWood, ax, y, zB + 0.2, door.w, 0.04, 0.35); for (let x = ax - door.w / 2 + 0.1; x < ax + door.w / 2 - 0.15; x += 0.26) box(bIntWood, x + 0.08, y + 0.12, zB + 0.2, 0.16, 0.2, 0.24); }
    quad(bGlow, [ax - 0.9, 0.4, zB + 0.008], [ax + 0.9, 0.4, zB + 0.008], [ax + 0.9, 1.5, zB + 0.008], [ax - 0.9, 1.5, zB + 0.008], { rgb: v === 1 ? [0.75, 0.4, 0.16] : [0.55, 0.3, 0.13], facing: [0, 0, 1] });
    doorEyes(ax, 2.71, ZF + 0.13);
    lightHints.push({ kind: 'interior', pos: new THREE.Vector3(ax, 2.2, -5.2) });
  }

  // The lantern shop: big front window into the interior, open door with eyes, balcony, display rails.
  function buildShopFront(h, xo0, xo1, roof, wb, rail) {
    const top = 2.6, sill = 0.95, xMull = -0.25, zP = ZF - 0.06;
    const win = { x0: xo0, x1: xMull - 0.06 }, door = { x0: xMull + 0.06, x1: xo1 };
    // window: low plank wall under the sill, frame, mullion post
    box(bPlankD, (win.x0 + win.x1) / 2, (FL + sill) / 2, zP, win.x1 - win.x0, sill - FL, 0.06);
    box(bTimber, (win.x0 + win.x1) / 2, sill + 0.03, zP + 0.04, win.x1 - win.x0 + 0.06, 0.06, 0.16);
    box(bTimber, xMull, (FL + top) / 2, zP, 0.12, top - FL, 0.14);
    box(bTimber, xo0 + 0.03, (FL + top) / 2, zP, 0.06, top - FL, 0.1);
    box(bTimber, xo1 - 0.03, (FL + top) / 2, zP, 0.06, top - FL, 0.1);
    // door leaves folded open inward
    for (const [hx, s] of [[door.x0 + 0.02, 1], [door.x1 - 0.02, -1]]) {
      const m = new THREE.Matrix4().makeRotationY(s * 80 * DEG).setPosition(hx, 0, zP - 0.03);
      box(bPlankL, s * 0.38, (FL + top) / 2, 0, 0.76, top - FL - 0.05, 0.04, { m });
    }
    doorEyes((door.x0 + door.x1) / 2, 2.71, ZF + 0.13);

    // interior room
    const ix0 = h.x0 + WT + 0.01, ix1 = h.x1 - WT - 0.01, iz0 = -9.0, iz1 = ZF - WT, iy0 = FL, iy1 = 3.22;
    const bInt = bDark;
    quad(bInt, [ix0, iy0, iz0], [ix1, iy0, iz0], [ix1, iy1, iz0], [ix0, iy1, iz0], { facing: [0, 0, 1] });
    quad(bInt, [ix0, iy0, iz1], [ix0, iy0, iz0], [ix0, iy1, iz0], [ix0, iy1, iz1], { facing: [1, 0, 0] });
    quad(bInt, [ix1, iy0, iz0], [ix1, iy0, iz1], [ix1, iy1, iz1], [ix1, iy1, iz0], { facing: [-1, 0, 0] });
    quad(bIntWood, [ix0, iy1, iz1], [ix1, iy1, iz1], [ix1, iy1, iz0], [ix0, iy1, iz0], { facing: [0, -1, 0] });
    quad(bIntWood, [ix0, iy0 + 0.001, iz0], [ix1, iy0 + 0.001, iz0], [ix1, iy0 + 0.001, iz1], [ix0, iy0 + 0.001, iz1], { facing: [0, 1, 0] });
    for (let z = iz1 - 0.6; z > iz0; z -= 1.2) box(bIntWood, (ix0 + ix1) / 2, iy1 - 0.08, z, ix1 - ix0, 0.16, 0.14);
    // wall skirting, darker
    box(bIntWood, (ix0 + ix1) / 2, iy0 + 0.06, iz0 + 0.01, ix1 - ix0, 0.12, 0.02);

    // counter behind the window
    const cx0 = win.x0 + 0.15, cx1 = win.x1 - 0.1, cz = -5.25, cTop = 1.08;
    box(bIntWood, (cx0 + cx1) / 2, (iy0 + cTop - 0.04) / 2, cz, cx1 - cx0, cTop - 0.04 - iy0, 0.6, { ao: [0.6, 1] });
    box(bIntWood, (cx0 + cx1) / 2, cTop - 0.02, cz, cx1 - cx0 + 0.08, 0.04, 0.68);
    const counterTop = new THREE.Vector3((cx0 + cx1) / 2, cTop, cz);
    // the ledger (covers, page stacks, turning page) is built by cloth.js on interior.counter.top
    // brass bell on a little stand
    const bellP = new THREE.Vector3(cx0 + 0.25, cTop, cz - 0.05);
    box(bIntWood, bellP.x, cTop + 0.015, bellP.z, 0.14, 0.03, 0.14);
    lathe(bBrass, [[0.07, 0], [0.068, 0.012], [0.055, 0.03], [0.042, 0.06], [0.03, 0.085], [0.012, 0.095], [0.0, 0.1]], 20, { m: new THREE.Matrix4().makeTranslation(bellP.x, cTop + 0.03, bellP.z) });
    cyl(bBrass, new THREE.Vector3(bellP.x, cTop + 0.125, bellP.z), new THREE.Vector3(bellP.x, cTop + 0.17, bellP.z), 0.008, 0.008, 6);
    lathe(bBrass, [[0, 0], [0.018, 0.01], [0.018, 0.03], [0, 0.04]], 10, { m: new THREE.Matrix4().makeTranslation(bellP.x, cTop + 0.165, bellP.z) });
    // brass scale: base, post, dial facing the window, pan
    const scP = new THREE.Vector3(cx1 - 0.3, cTop, cz - 0.08);
    box(bBrass, scP.x, cTop + 0.02, scP.z, 0.2, 0.04, 0.16);
    cyl(bBrass, new THREE.Vector3(scP.x, cTop + 0.04, scP.z), new THREE.Vector3(scP.x, cTop + 0.2, scP.z), 0.02, 0.02, 8);
    cyl(bBrass, new THREE.Vector3(scP.x, cTop + 0.2, scP.z - 0.01), new THREE.Vector3(scP.x, cTop + 0.2, scP.z + 0.03), 0.09, 0.09, 24, { caps: true });
    cyl(bPaper, new THREE.Vector3(scP.x, cTop + 0.2, scP.z + 0.03), new THREE.Vector3(scP.x, cTop + 0.2, scP.z + 0.033), 0.075, 0.075, 24, { caps: true });
    box(bIntWood, scP.x + 0.02, cTop + 0.225, scP.z + 0.036, 0.005, 0.06, 0.003);
    lathe(bBrass, [[0, 0], [0.11, 0.005], [0.12, 0.025], [0.118, 0.03]], 20, { m: new THREE.Matrix4().makeTranslation(scP.x, cTop + 0.3, scP.z) });
    cyl(bBrass, new THREE.Vector3(scP.x, cTop + 0.2, scP.z), new THREE.Vector3(scP.x, cTop + 0.3, scP.z), 0.01, 0.01, 6);

    // back shelves with glass jars (left part of the back wall)
    const sx0 = ix0 + 0.15, sx1 = 0.3, sz = iz0 + 0.18, boards = [0.75, 1.2, 1.65, 2.1, 2.55];
    for (const x of [sx0 + 0.03, sx1 - 0.03, (sx0 + sx1) / 2]) box(bIntWood, x, (iy0 + 2.6) / 2, sz, 0.05, 2.6 - iy0, 0.34);
    const jr = stream('jars');
    const shelfBoards = [];
    // Round 3: five jar types (jar, bottle, squat pot, apothecary with a glass dome, tall canister), three glass tints,
    // four lid kinds and stepped heights, plus a few other goods (brass tea tins, paper lantern boxes, small pots);
    // identicalJarsPerShelf counts the largest group of jars sharing type, tint, lid and 3 cm height step on one board.
    const TINTS = [bJarA, bJarB, bJarC], LIDS = ['wood', 'brass', 'cork', 'none'];
    const jarProf = (type, r, hgt) => type === 'bottle' ? [[0, 0], [r * 0.85, 0.002], [r, 0.02], [r, hgt * 0.55], [r * 0.45, hgt * 0.72], [r * 0.3, hgt * 0.8], [r * 0.3, hgt], [0, hgt + 0.002]]
      : type === 'squat' ? [[0, 0], [r * 0.8, 0.002], [r * 1.15, hgt * 0.35], [r * 1.1, hgt * 0.7], [r * 0.7, hgt * 0.95], [r * 0.65, hgt], [0, hgt + 0.002]]
      : type === 'apothecary' ? [[0, 0], [r, 0.004], [r, hgt * 0.8], [r * 0.95, hgt * 0.84], [r * 0.6, hgt * 0.97], [r * 0.2, hgt], [r * 0.12, hgt + 0.03], [0, hgt + 0.035]]
      : type === 'tall' ? [[0, 0], [r * 0.9, 0.002], [r * 0.9, hgt * 0.96], [r * 0.85, hgt], [0, hgt + 0.002]]
      : [[0, 0], [r * 0.85, 0.002], [r, 0.02], [r, hgt * 0.75], [r * 0.7, hgt * 0.9], [r * 0.55, hgt], [r * 0.55, hgt + 0.015], [0, hgt + 0.016]];
    for (const y of boards) {
      box(bIntWood, (sx0 + sx1) / 2, y, sz, sx1 - sx0, 0.035, 0.36);
      shelfBoards.push({ y: y + 0.0175, x0: sx0, x1: sx1, z: sz });
      const yb = y + 0.0175, groups = new Map();
      if (y > 2.5) {
        // top board: paper lantern boxes and folded lanterns
        for (let x = sx0 + 0.12; x < sx1 - 0.2; x += 0.26 + jr() * 0.08) { const bw = 0.18 + jr() * 0.06, bh = 0.08 + jr() * 0.1; box(jr() < 0.5 ? bPaper : bPlankL, x + bw / 2, yb + bh / 2, sz, bw, bh, 0.24); }
        continue;
      }
      let x = sx0 + 0.1;
      while (x < sx1 - 0.14) {
        if (Math.abs(x - (sx0 + sx1) / 2) < 0.08) { x += 0.1; continue; }
        if (jr() < 0.14) {
          // another kind of goods between the jars
          const k = jr(), m = new THREE.Matrix4().makeTranslation(x + 0.05, yb, sz);
          if (k < 0.4) cyl(bBrass, new THREE.Vector3(x + 0.05, yb, sz), new THREE.Vector3(x + 0.05, yb + 0.12 + jr() * 0.06, sz), 0.045, 0.045, 12, { caps: true });
          else if (k < 0.7) box(bPaper, x + 0.07, yb + 0.05, sz, 0.14, 0.1, 0.18);
          else lathe(bPlaster, [[0, 0], [0.04, 0], [0.06, 0.05], [0.035, 0.1], [0.04, 0.11], [0, 0.11]], 12, { m });
          x += 0.17; continue;
        }
        const type = ['jar', 'bottle', 'squat', 'apothecary', 'tall'][Math.floor(jr() * 5)];
        const r = type === 'bottle' ? 0.035 + jr() * 0.015 : type === 'squat' ? 0.05 + jr() * 0.025 : 0.04 + jr() * 0.035;
        const hgt = type === 'squat' ? 0.09 + jr() * 0.05 : type === 'tall' ? 0.22 + jr() * 0.08 : 0.12 + jr() * 0.14;
        const rw = r * (type === 'squat' ? 1.15 : 1);
        if (x + 2 * rw > sx1 - 0.08) break;
        const ti = Math.floor(jr() * 3), lid = type === 'bottle' ? (jr() < 0.6 ? 'cork' : 'none') : type === 'apothecary' ? 'none' : LIDS[Math.floor(jr() * 4)];
        const m = new THREE.Matrix4().makeTranslation(x + rw, yb, sz + (jr() - 0.5) * 0.08);
        lathe(TINTS[ti], jarProf(type, r, hgt), QL ? 14 : 10, { m });
        const lr = type === 'bottle' ? r * 0.32 : type === 'tall' ? r * 0.92 : type === 'squat' ? r * 0.7 : r * 0.62;
        if (lid === 'wood') lathe(bIntWood, [[0, hgt + 0.002], [lr, hgt + 0.004], [lr, hgt + 0.03], [0, hgt + 0.035]], 10, { m });
        else if (lid === 'brass') lathe(bBrass, [[0, hgt + 0.002], [lr * 1.05, hgt + 0.004], [lr * 1.05, hgt + 0.018], [lr * 0.4, hgt + 0.03], [0, hgt + 0.032]], 10, { m });
        else if (lid === 'cork') lathe(bPlankL, [[0, hgt - 0.01], [lr, hgt - 0.008], [lr * 1.1, hgt + 0.02], [0, hgt + 0.022]], 8, { m });
        const sig = `${type}|${ti}|${lid}|${Math.round(hgt / 0.03)}`;
        groups.set(sig, (groups.get(sig) || 0) + 1);
        x += 2 * rw + 0.035 + jr() * 0.05;
      }
      const mx = groups.size ? Math.max(...groups.values()) : 0;
      jarStats.identicalMax = Math.max(jarStats.identicalMax, mx);
      jarStats.perShelf.push([...groups.values()].reduce((a2, b2) => a2 + b2, 0));
    }
    // back-wall cabinet and shelf (right part) with stock; the CRT TV now stands forward on its own low stand, turned
    // toward the window (round 3: on the back shelf it read as a dark speck)
    const tx0 = 0.55, tx1 = ix1 - 0.15, tShelfY = 1.3;
    box(bIntWood, (tx0 + tx1) / 2, (iy0 + 0.9) / 2, iz0 + 0.27, tx1 - tx0, 0.9 - iy0, 0.5, { ao: [0.6, 1] });
    box(bIntWood, (tx0 + tx1) / 2, tShelfY, iz0 + 0.3, tx1 - tx0, 0.04, 0.6);
    for (const x of [tx0 + 0.1, tx1 - 0.1]) slopedBox(bIntWood, x - 0.02, x + 0.02, iz0 + 0.01, tShelfY - 0.3, iz0 + 0.5, tShelfY - 0.03, 0.02, 0.02);
    for (let x = tx0 + 0.12, k = 0; x < tx1 - 0.15; x += 0.26, k++) {
      if (k % 2) lathe(bPlaster, [[0, 0], [0.06, 0], [0.09, 0.08], [0.05, 0.17], [0.06, 0.2], [0, 0.2]], 12, { m: new THREE.Matrix4().makeTranslation(x, tShelfY + 0.02, iz0 + 0.3) });
      else box(bPaper, x, tShelfY + 0.09, iz0 + 0.3, 0.18, 0.14, 0.22);
      box(k % 2 ? bPaper : bPlankL, x, 0.9 + 0.06, iz0 + 0.27, 0.2, 0.1, 0.3);
    }
    const tvX = 0.95, tvZ = -7.45, tvTop = 1.12;
    box(bIntWood, tvX, (iy0 + tvTop - 0.03) / 2, tvZ, 0.7, tvTop - 0.03 - iy0, 0.5, { ao: [0.6, 1] });
    box(bIntWood, tvX, tvTop - 0.015, tvZ, 0.76, 0.03, 0.54);
    const tvFacing = new THREE.Vector3(-0.42, 0, 0.91).normalize(), tz = tvZ;
    // the CRT TV itself is built by screens.js on interior.tvShelf.top (room for 0.52 x 0.40 x 0.42 m, facing +z)
    // lanterns hanging inside from the ceiling beams (stock)
    for (let z = iz1 - 0.6; z > iz0; z -= 1.2) addSupport([new THREE.Vector3(ix0, iy1 - 0.16, z), new THREE.Vector3(ix1, iy1 - 0.16, z)]);
    for (let k = 0; k < 7; k++) addLantern(new THREE.Vector3(ix0 + 0.5 + k * ((ix1 - ix0 - 1) / 6), iy1 - 0.16, iz1 - 1.8 - (k % 2) * 1.2), { group: 'interior', swayGain: 0.25 });
    lightHints.push({ kind: 'shopInterior', pos: new THREE.Vector3((ix0 + ix1) / 2, 2.5, -6.2) });

    // balcony: slab, set-back upper wall with windows, railing with balusters
    const bz0 = -4.9, bz1 = ZF + 0.12, slabY = 3.34;
    box(bTimber, (h.x0 + h.x1) / 2, slabY, (bz0 + bz1) / 2, ix1 - ix0, 0.1, bz1 - bz0);
    box(bTimber, (h.x0 + h.x1) / 2, slabY - 0.02, bz1 - 0.03, ix1 - ix0, 0.16, 0.08);
    const yUp = roof.yAt(bz0) - 0.05;
    box(wb, (h.x0 + h.x1) / 2, (slabY + yUp) / 2, bz0 - WT / 2, ix1 - ix0, yUp - slabY, WT);
    // round 4: the open window is 0.75 m wide with a 12 cm leaf gap, so its leaves stay clear of the party wall and
    // of the balcony door (they reached 22 cm into the wall and 30 cm over the door)
    const upWall = { id: 'shop-upper', x0: ix0, x1: ix1, y0: slabY, y1: yUp, z: bz0 };
    windowUnit({ x0: ix0 + 0.56, x1: ix0 + 1.31, y0: 3.75, y1: 4.95, zF: bz0, shut: 'shutterTeal', open: true, glow: [1.5, 0.8, 0.35], leafGap: 0.12, wall: upWall });
    windowUnit({ x0: ix1 - 1.45, x1: ix1 - 0.45, y0: 3.75, y1: 4.95, zF: bz0, shut: 'shutterTeal', open: false, half: [20, 55], glow: [1.2, 0.62, 0.28], wall: upWall });
    // door to the balcony between them
    box(bPlankD, (h.x0 + h.x1) / 2, 4.1, bz0 + 0.03, 0.9, 1.5, 0.05);
    facadeRecs.push({ wall: upWall, zF: bz0, x0: (h.x0 + h.x1) / 2 - 0.45, x1: (h.x0 + h.x1) / 2 + 0.45, y0: 3.35, y1: 4.85, facing: [0, 0, 1] });
    const rz = bz1 - 0.04, hr = slabY + 0.95;
    box(bTimber, (h.x0 + h.x1) / 2, hr, rz, ix1 - ix0, 0.07, 0.09);
    box(bTimber, (h.x0 + h.x1) / 2, slabY + 0.12, rz, ix1 - ix0, 0.05, 0.06);
    for (let x = ix0 + 0.04; x < ix1; x += 0.6) box(bTimber, x, (slabY + hr) / 2, rz, 0.07, hr - slabY, 0.07);
    for (let x = ix0 + 0.14; x < ix1 - 0.05; x += 0.12) box(bTimber, x, slabY + 0.5, rz, 0.025, 0.7, 0.025);

    // display rails: under the pentroof eave and under the main roof eave over the balcony
    const winC = (win.x0 + win.x1) / 2;
    const rail2Y = rail.pY0 + 0.04 - (rail.z - 0.42 - ZF) * rail.tan - 0.1;
    box(bTimber, (xo0 + xo1) / 2, rail2Y, rail.z - 0.42, xo1 - xo0, 0.06, 0.06);
    addSupport([new THREE.Vector3(xo0, rail2Y - 0.03, rail.z - 0.42), new THREE.Vector3(xo1, rail2Y - 0.03, rail.z - 0.42)]);
    // Two depths of display lanterns over the door side only: the window span stays clear for the Window view
    // (lanterns there sat 1.2-1.6 m from that camera and filled the frame).
    const winHalf = (win.x1 - win.x0) / 2 + 0.12;
    for (let x = xo0 + 0.3; x <= xo1 - 0.1; x += 0.34) {
      if (Math.abs(x - winC) < winHalf) continue;
      addLantern(new THREE.Vector3(x, rail.y - 0.06, rail.z), { group: 'shopFront' });
    }
    for (let x = xo0 + 0.47; x <= xo1 - 0.1; x += 0.36) {
      if (Math.abs(x - winC) < winHalf + 0.25) continue;
      addLantern(new THREE.Vector3(x, rail2Y - 0.03, rail.z - 0.42), { group: 'shopFront', shape: 'long' });
    }
    const zER = ZF + 0.25, yER = roof.yAt(zER) - 0.2;
    box(bTimber, (h.x0 + h.x1) / 2, yER, zER, h.x1 - h.x0 - 0.1, 0.1, 0.1);
    addSupport([new THREE.Vector3(h.x0, yER - 0.05, zER), new THREE.Vector3(h.x1, yER - 0.05, zER)]);
    for (let x = ix0 + 0.22; x <= ix1 - 0.15; x += 0.4) addLantern(new THREE.Vector3(x, yER - 0.05, zER), { group: 'balcony' });

    const front = new THREE.Box3(new THREE.Vector3(h.x0, 0, ZF - WT), new THREE.Vector3(h.x1, roof.yAt(ZF), ZF + 1.45));
    // the opening boxes reach 10 cm in front of the facade (main.js places the Window view and its lights from max.z);
    // frameFaceZ is the timber frame's real front face, for an opening glow that should sit on the frame (round 5)
    const zFace = zP + 0.07;
    const windowBox = new THREE.Box3(new THREE.Vector3(win.x0, sill, ZF - WT), new THREE.Vector3(win.x1, top, ZF + 0.1));
    return {
      front, window: windowBox, door: new THREE.Box3(new THREE.Vector3(door.x0, FL, ZF - WT), new THREE.Vector3(door.x1, top, ZF + 0.1)),
      ceilingY: iy1, groundStoreyTop: slabY - 0.05, frameFaceZ: zFace,
      balconyEaveRail: { y: yER - 0.05, z: zER, x0: ix0, x1: ix1 }, pentroofRail: rail,
      interior: {
        room: new THREE.Box3(new THREE.Vector3(ix0, iy0, iz0), new THREE.Vector3(ix1, iy1, iz1)),
        counter: Object.assign(counterTop.clone(), { top: counterTop, size: { x: cx1 - cx0, z: 0.68 }, box: new THREE.Box3(new THREE.Vector3(cx0, iy0, cz - 0.34), new THREE.Vector3(cx1, cTop, cz + 0.34)) }),
        shelf: { boards: shelfBoards, box: new THREE.Box3(new THREE.Vector3(sx0, iy0, iz0), new THREE.Vector3(sx1, 2.6, sz + 0.18)) },
        tvShelf: Object.assign(new THREE.Vector3(tvX, tvTop, tz), { normal: tvFacing.clone(), facing: tvFacing.clone(), box: new THREE.Box3(new THREE.Vector3(tvX - 0.38, iy0, tz - 0.27), new THREE.Vector3(tvX + 0.38, tvTop, tz + 0.27)) }),
        bell: bellP.clone().setY(cTop + 0.08), scale: scP.clone().setY(cTop + 0.2),
      },
    };
  }

  // Widths 3.6-5.6 m and eaves 3.7-5.9 m (about +-20 %), overhangs 0.75-0.9 m; each open front sells its own goods.
  const HOUSES = [
    { id: 'h1', x0: -16, x1: -10.4, eave: 4.6, floors: 1, tile: 'tileOld', age: 0.85, shut: 'shutterGreen', ov: 0.85, pitch: 26 * DEG, doorAt: 0.35, flap: true, flapColor: 0x7a2f2a, goods: 'tea', glow: [1.35, 0.7, 0.3], tableAt: 0.75 },
    { id: 'h2', x0: -10.4, x1: -6.8, eave: 5.9, floors: 2, tile: 'tileNew', age: 0.45, shut: 'shutterTeal', ov: 0.8, pitch: 29 * DEG, doorAt: 0.6, flap: true, flapColor: 0x2f5f7a, goods: 'cloth', upperN: 2, upperW: 0.7, leafGap: 0.12, upperBalcony: true, flipOpen: true, shutWood: true, half: [[0, 0], [10, 50]], glow: [1.55, 0.92, 0.48] },
    { id: 'h3', x0: -6.8, x1: -3, eave: 3.75, floors: 1, tile: 'tileOld', age: 0.7, shut: 'shutterGreen', ov: 0.75, pitch: 25 * DEG, doorAt: 0.5, flap: true, flapColor: 0xc08a2a, goods: 'ceramics', glow: [1.5, 0.78, 0.34], tableAt: 0.2 },
    { id: 'shop', kind: 'shop', x0: -3, x1: 2, eave: 5.45, floors: 2, balcony: true, tile: 'tileOld', age: 0.62, shut: 'shutterTeal', ov: 0.75, pitch: 27 * DEG },
    { id: 'h5', x0: 2, x1: 6, eave: 5.2, floors: 2, tile: 'tileOld', pentTile: 'tileNew', age: 0.9, shut: 'shutterGreen', ov: 0.9, pitch: 28 * DEG, doorAt: 0.45, flap: true, flapColor: 0x3d6b48, openUpper: true, goods: 'tailor', upperN: 2, upperW: 0.85, upperOpen: [false, false], half: [[65, 25], [20, 70]], shutWood: true, upperBalcony: true, glow: [1.4, 0.74, 0.32], tableAt: 0.7 },
  ];
  const built = {};
  for (const h of HOUSES) built[h.id] = buildHouse(h);

  // lanterns on the neighbours' pentroof rails, awning flaps on their pentroof eaves
  for (const h of HOUSES) {
    if (h.kind === 'shop') continue;
    const r = built[h.id].rail, xc = (h.x0 + h.x1) / 2;
    // front depth: a sagging string in front of the pentroof eave beam (clear of the awning flap in the middle)
    const sa = new THREE.Vector3(h.x0 + WT + 0.08, r.y + 0.03, r.z + 0.16), sb = new THREE.Vector3(h.x1 - WT - 0.08, r.y + 0.03, r.z + 0.16);
    const sPts = catenary(sa, sb, 0.08, 12);
    tube(bCord, sPts, () => 0.01, 4, { n: 16 }); addSupport(sPts); wires.push(sPts);
    for (const p of [sa, sb]) box(bCord, p.x, p.y + 0.02, p.z - 0.07, 0.03, 0.03, 0.16);
    for (let x = sa.x + 0.22; x < sb.x - 0.15; x += 0.4) {
      if (h.flap && Math.abs(x - xc) < 0.98) continue;
      const t = (x - sa.x) / (sb.x - sa.x);
      addLantern(new THREE.Vector3(x, sa.y - 0.08 * 4 * t * (1 - t), sa.z), { group: 'eave' });
    }
    // back depth: a batten under the pentroof with long lanterns across the whole front
    const bz = ZF + 0.45, by = 2.9;
    box(bTimber, xc, by, bz, h.x1 - h.x0 - 2 * WT - 0.1, 0.06, 0.06);
    addSupport([new THREE.Vector3(h.x0 + WT, by - 0.03, bz), new THREE.Vector3(h.x1 - WT, by - 0.03, bz)]);
    for (let x = h.x0 + WT + 0.45; x < h.x1 - WT - 0.3; x += 0.62) addLantern(new THREE.Vector3(x, by - 0.03, bz), { group: 'eave', shape: 'long', scale: 0.8 + lrng() * 0.2 });
    if (h.flap) {
      const e = eaveLines.find((l) => l.kind === 'pentroof' && Math.abs(l.a.x - (h.x0 + WT)) < 1e-6);
      const fa = new THREE.Vector3(h.x0 + WT + 0.1, r.y - 0.06, r.z + 0.06), fb = new THREE.Vector3(h.x1 - WT - 0.1, r.y - 0.06, r.z + 0.06);
      const fc = fa.clone().lerp(fb, 0.5);   // top centre; flap spans the eave minus the end lanterns' room
      flapAnchors.push({ id: h.id, pos: fc, top: fc, position: fc, a: fa, b: fb, width: Math.min(1.6, fa.distanceTo(fb) - 1.0), height: 0.34, normal: new THREE.Vector3(0, 0, 1), eaveY: e ? e.a.y : r.y, color: h.flapColor });
    }
  }

  // filler rows beyond the main five (lite: coarse roofs, closed or glowing fronts)
  const fr = stream('fillers');
  let fx = -16;
  const fillers = [];
  while (fx > -56) { const w = 4.2 + fr() * 1.8; fillers.push({ x0: fx - w, x1: fx }); fx -= w; }
  fx = 16; while (fx < 27) { const w = 4.2 + fr() * 1.6; fillers.push({ x0: fx, x1: fx + w }); fx += w; }
  fillers.forEach((f, k) => {
    const floors = fr() < 0.5 ? 2 : 1;
    const h = { id: 'f' + k, lite: true, x0: f.x0, x1: f.x1, eave: floors === 2 ? 5.1 + fr() * 0.7 : 3.9 + fr() * 0.5, floors, tile: fr() < 0.25 ? 'tileNew' : 'tileOld', age: 0.5 + fr() * 0.45, shut: fr() < 0.5 ? 'shutterTeal' : 'shutterGreen', ov: 0.8, pitch: (25 + fr() * 4) * DEG, doorAt: 0.3 + fr() * 0.4, openUpper: fr() < 0.5, variant: k % 4, shutWood: k % 3 === 0, half: k % 2 ? [[0, 40]] : null };
    // round 4: the house right of the gate meets the right frame edge of the quay view (x ~17.5 at the facade); its
    // windows sit in its right half, so the frame edge cuts plain wall instead of half a lit window
    if (f.x0 === 16) { h.upperN = 1; h.upperW = 0.95; h.upperAt = [0.74]; h.ventAt = 0.74; }
    built[h.id] = buildHouse(h);
    if (fr() < 0.7) { const r = built[h.id].rail; addLantern(new THREE.Vector3(lerp(r.x0, r.x1, 0.3), r.y - 0.04, r.z), { group: 'eave' }); addLantern(new THREE.Vector3(lerp(r.x0, r.x1, 0.7), r.y - 0.04, r.z), { group: 'eave' }); }
  });

  // ---------------------------------------------------------------- assembly-hall gate (the one swept roof)
  // Double eave (round 3): a lower swept skirt roof around the hall and the main swept roof above it, a light lime
  // band between the two so the silhouette separates from the hills, square stone pillars with gold lines, two steps
  // and a threshold, lanterns on timber brackets. Both eaves belong to the one gate, so sweptRoofs stays 1.
  // round 4: main roof raised (yE 5.0 -> 5.6, H 1.6 -> 1.8) so the hall ridge stands level with the tallest neighbour
  // (gateRidgeRatio ~1.0) and the lime band between the eaves has room for the name board
  const G = { cx: 11, cz: -6.8, w: 8.2, d: 4.8, yE: 5.6, H: 1.8, p: 1.5, L: 0.45, t0: 0.62, q: 3, base: 0.12, ridge: 0.45, thick: 0.22 };
  const G2 = { cx: 11, cz: -6.8, w: 9.3, d: 6.0, yE: 3.95, H: 1.3, p: 1.5, L: 0.5, t0: 0.55, q: 3, base: 0.12, ridge: 0.45, thick: 0.16 };
  const gYo = (o, u, v) => o.yE + roofY(u, v, o), gXo = (o, u) => o.cx + (u * o.w) / 2, gZo = (o, v) => o.cz + (v * o.d) / 2;
  const gY = (u, v) => gYo(G, u, v), gX = (u) => gXo(G, u), gZ = (v) => gZo(G, v);
  // y of a roof's underside above world (x, z)
  const underY = (o, x, z) => gYo(o, (x - o.cx) / (o.w / 2), (z - o.cz) / (o.d / 2)) - o.thick;
  function sweptRoof(o, tA, stat) {
    // four slope patches split along the hips (no smooth cell straddles a crease), from t = tA out to the eave
    const nS = QL ? 28 : 18, nT = QL ? 16 : 10;
    for (const [kind, sgn] of [['fb', 1], ['fb', -1], ['side', 1], ['side', -1]]) {
      const fp = [];
      const mk = (off, ao) => gridData(nS, nT, (i, j) => {
        const s = (i / nS) * 2 - 1, t = tA + (j / nT) * (1 - tA);
        let u, v;
        if (kind === 'fb') { u = s * (o.ridge + t * (1 - o.ridge)); v = sgn * t; } else { u = sgn * (o.ridge + t * (1 - o.ridge)); v = s * t; }
        if (off === 0) fp.push([u, v]);
        const uu = kind === 'fb' ? (u * o.w) / 2 : (v * o.d) / 2, vv = t * (kind === 'fb' ? o.d / 2 : (o.w / 2) * (1 - o.ridge));
        return [gXo(o, u), gYo(o, u, v) + off, gZo(o, v), uu, vv, ao];
      });
      const top = mk(0, 1);
      appendMesh(bGreen, top, { facing: [0, 1, 0], stat });
      const side = (k) => { const [u, v] = fp[k]; const ax = Math.max(0, (Math.abs(u) - o.ridge) / (1 - o.ridge)), az = Math.abs(v); const dd = ax - az; return Math.abs(dd) < 1e-6 ? 0 : Math.sign(dd); };
      for (let k = 0; k < top.idx.length; k += 3) {
        const a = side(top.idx[k]), b = side(top.idx[k + 1]), c = side(top.idx[k + 2]);
        if (Math.max(a, b, c) > 0 && Math.min(a, b, c) < 0) stats.hipSpeckles++;
      }
      appendMesh(bTimber, mk(-o.thick, 0.6), { facing: [0, -1, 0] });
      const edge = gridData(nS, 1, (i, j) => {
        const s = (i / nS) * 2 - 1; let u, v;
        if (kind === 'fb') { u = s; v = sgn; } else { u = sgn; v = s; }
        return [gXo(o, u), gYo(o, u, v) - (j ? o.thick : 0), gZo(o, v), kind === 'fb' ? (u * o.w) / 2 : (v * o.d) / 2, j ? 0 : o.thick, 0.8];
      });
      appendMesh(bGreen, edge, { facing: kind === 'fb' ? [0, 0, sgn] : [sgn, 0, 0] });
    }
    // red-gold fascia board following the eave just inside the edge (it lifts with the corners)
    const k = 0.965, NF = 40, fh = o === G ? 0.32 : 0.24, ring = [];
    for (let i = 0; i < NF; i++) ring.push([lerp(-1, 1, i / NF), 1]);
    for (let i = 0; i < NF / 2; i++) ring.push([1, lerp(1, -1, i / (NF / 2))]);
    for (let i = 0; i < NF; i++) ring.push([lerp(1, -1, i / NF), -1]);
    for (let i = 0; i <= NF / 2; i++) ring.push([-1, lerp(-1, 1, i / (NF / 2))]);
    for (const [inset, fac] of [[0, 1], [0.025, -1]]) {
      const pos = [], uv = [], idx = []; let arc = 0;
      ring.forEach(([u, v], i) => {
        const uk = u * (k - inset), vk = v * (k - inset * (o.w / o.d));
        const x = gXo(o, uk), z = gZo(o, vk), yt = gYo(o, uk, vk) - o.thick + 0.01;
        if (i > 0) { const [pu, pv] = ring[i - 1]; arc += Math.hypot((u - pu) * o.w / 2, (v - pv) * o.d / 2); }
        pos.push(x, yt, z, x, yt - fh, z); uv.push(arc, fh, arc, 0);
      });
      for (let i = 0; i < ring.length - 1; i++) { const a = i * 2; fac > 0 ? idx.push(a, a + 1, a + 3, a, a + 3, a + 2) : idx.push(a, a + 3, a + 1, a, a + 2, a + 3); }
      appendMesh(bFascia, { pos, uv, idx });
    }
    // round 4: a light lime bead along the eave edge, so the swept outline reads against the hills at night
    {
      const pts = [];
      for (let i = 0; i < ring.length; i += 2) { const [u, v] = ring[i]; pts.push(new THREE.Vector3(gXo(o, u * 0.995), gYo(o, u * 0.995, v * 0.995) + 0.025, gZo(o, v * 0.995))); }
      tube(bPlaster, pts, () => (o === G ? 0.045 : 0.038), QL ? 6 : 5, { n: QL ? 180 : 120 });
    }
    // round 5: tile rows on the lower (skirt) roof: raised glazed cover rolls down the slope, ~0.32 m apart at the eave
    if (o === G2) {
      const lift = 0.035, rr = 0.032, NT = 8;
      for (const [kind, sgn] of [['fb', 1], ['side', 1], ['side', -1]]) {
        const span = kind === 'fb' ? o.w : o.d, nR = Math.round(span / 0.32);
        for (let r = 1; r < nR; r++) {
          const s = (r / nR) * 2 - 1, pts = [];
          for (let i = 0; i <= NT; i++) {
            const t = tA + (i / NT) * (1 - tA) * 0.985;
            let u, v;
            if (kind === 'fb') { u = s * (o.ridge + t * (1 - o.ridge)); v = sgn * t; } else { u = sgn * (o.ridge + t * (1 - o.ridge)); v = s * t; }
            pts.push(new THREE.Vector3(gXo(o, u), gYo(o, u, v) + lift, gZo(o, v)));
          }
          tube(bGreen, pts, () => rr, 4, { n: 10 });
          stats.lowerRoofRows = (stats.lowerRoofRows || 0) + 1;
        }
      }
    }
    // hip caps along the four creases from tA, each with a clear upturned tip at the corner
    for (const su of [-1, 1]) for (const sv of [-1, 1]) {
      const pts = [];
      for (let i = 0; i <= 14; i++) { const t = tA + (i / 14) * (1 - tA), u = su * (o.ridge + t * (1 - o.ridge)), v = sv * t; pts.push(new THREE.Vector3(gXo(o, u), gYo(o, u, v) + 0.035, gZo(o, v))); }
      const c = pts[pts.length - 1], dir = new THREE.Vector3(su * o.w / 2 * (1 - o.ridge), 0, sv * o.d / 2).normalize();
      pts.push(c.clone().addScaledVector(dir, 0.18).add(new THREE.Vector3(0, 0.14, 0)));
      pts.push(c.clone().addScaledVector(dir, 0.3).add(new THREE.Vector3(0, 0.42, 0)));
      tube(bGreen, pts, (t) => (t < 0.85 ? 0.085 : lerp(0.085, 0.045, (t - 0.85) / 0.15)), QL ? 10 : 6, { n: QL ? 40 : 24 });
    }
  }
  {
    // brick hall body, stone plinth, door with frame, plaque, couplet boards
    // round 5: body widened 5.6 -> 6.8 m (+21 %), both roofs with it (main 7.6 -> 8.2, skirt 8.8 -> 9.3)
    const bx0 = 7.6, bx1 = 14.4, bzF = -5.0, bzB = -8.6, top = 4.25, py = 0.35;
    box(bQuay, 11, py / 2, -6.7, 7.6, py, 4.6, { ao: [0.7, 1] });
    // two steps up to the plinth, under the lower eave
    box(bQuay, 11, 0.06, -3.87, 3.0, 0.12, 0.34, { ao: [0.75, 1] });
    box(bQuay, 11, 0.12, -4.22, 3.0, 0.24, 0.36, { ao: [0.75, 1] });
    box(bBrick, 11, (py + top) / 2, (bzB + bzF - 0.4) / 2, bx1 - bx0, top - py, bzF - 0.4 - bzB, { skip: 'ny' });
    const dx0 = 10.2, dx1 = 11.8, dTop = 3.0, zf = bzF - 0.2;
    box(bBrick, (bx0 + dx0) / 2, (py + top) / 2, zf, dx0 - bx0, top - py, 0.4, { skip: 'ny', ao: [0.75, 1] });
    box(bBrick, (dx1 + bx1) / 2, (py + top) / 2, zf, bx1 - dx1, top - py, 0.4, { skip: 'ny', ao: [0.75, 1] });
    box(bBrick, 11, (dTop + top) / 2, zf, dx1 - dx0, top - dTop, 0.4);
    // round 5: two-leaf door: red lacquer leaves with raised stiles and rails (three panels each), gold panel lines,
    // rows of brass studs, ring pulls and a dark meeting gap
    for (const s of [0, 1]) {
      const lx = dx0 + 0.4 + s * 0.8, lz = bzF - 0.3, lh = dTop - py, fz = lz + 0.03;
      box(bFascia, lx, (py + dTop) / 2, lz, 0.78, lh, 0.06);
      for (const ex of [-0.34, 0.34]) box(bFascia, lx + ex, (py + dTop) / 2, fz + 0.012, 0.1, lh, 0.024);
      const rails = [py + 0.07, py + 0.62, py + 1.5, dTop - 0.07];
      for (const ry of rails) box(bFascia, lx, ry, fz + 0.012, 0.58, ry === rails[0] || ry === rails[3] ? 0.14 : 0.1, 0.024);
      for (let k = 0; k < 3; k++) {
        const ya = rails[k] + 0.08, yb2 = rails[k + 1] - 0.08, ym = (ya + yb2) / 2, ph2 = yb2 - ya;
        for (const ex of [-0.24, 0.24]) box(bBrass, lx + ex, ym, fz + 0.002, 0.014, ph2 - 0.04, 0.008);
        for (const ey of [ya + 0.02, yb2 - 0.02]) box(bBrass, lx, ey, fz + 0.002, 0.48, 0.014, 0.008);
      }
      for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) {
        const sx = lx - 0.17 + c * 0.17, sy = py + 0.62 + 0.22 + r * 0.16;
        cyl(bBrass, new THREE.Vector3(sx, sy, fz), new THREE.Vector3(sx, sy, fz + 0.022), 0.022, 0.012, 6, { caps: true });
      }
      const rx = lx + (s ? -0.3 : 0.3), ry2 = py + 1.2;
      cyl(bBrass, new THREE.Vector3(rx, ry2, fz + 0.02), new THREE.Vector3(rx, ry2, fz + 0.04), 0.045, 0.04, 10, { caps: true });
      const ring = []; for (let i = 0; i <= 12; i++) { const a = (i / 12) * TAU; ring.push(new THREE.Vector3(rx + 0.06 * Math.sin(a), ry2 - 0.06 - 0.06 * Math.cos(a), fz + 0.05)); }
      tube(bBrass, ring, () => 0.008, 4, { n: 16 });
    }
    box(bTimber, 11, (py + dTop) / 2, bzF - 0.265, 0.02, dTop - py, 0.01);
    quad(bDark, [dx0, py, bzF - 0.34], [dx1, py, bzF - 0.34], [dx1, dTop, bzF - 0.34], [dx0, dTop, bzF - 0.34], { facing: [0, 0, 1] });
    box(bQuay, 11, py + 0.07, bzF - 0.2, dx1 - dx0, 0.14, 0.26);                 // raised threshold in the doorway
    box(bQuay, dx0 - 0.09, (py + dTop) / 2, bzF + 0.03, 0.18, dTop - py, 0.08);
    box(bQuay, dx1 + 0.09, (py + dTop) / 2, bzF + 0.03, 0.18, dTop - py, 0.08);
    box(bQuay, 11, dTop + 0.1, bzF + 0.04, dx1 - dx0 + 0.36, 0.2, 0.1);
    doorEyes(11, dTop + 0.1, bzF + 0.09, 0.45, 0.075);
    box(bFascia, 11, 3.6, bzF + 0.04, 1.9, 0.5, 0.06);
    box(bTimber, 11, 3.6, bzF + 0.075, 1.7, 0.36, 0.01);
    for (const x of [9.75, 12.25]) { box(bTimber, x, 1.75, bzF + 0.04, 0.34, 2.3, 0.05); box(bFascia, x, 1.75, bzF + 0.07, 0.22, 2.1, 0.01); }
    // walls from the lower eave up to the main roof underside: a light lime band on the front and sides, brick behind
    const strip = (b, pts, facing, yb) => {
      const d = gridData(pts.length - 1, 1, (i, j) => { const [x, z, uu] = pts[i]; return [x, j ? underY(G, x, z) + 0.02 : yb, z, uu, j ? 0.5 : 0, j ? 0.85 : 1]; });
      appendMesh(b, d, { facing });
    };
    const N8 = 16, line = (xa, za, xb, zb) => Array.from({ length: N8 + 1 }, (_, i) => [lerp(xa, xb, i / N8), lerp(za, zb, i / N8), Math.hypot(xb - xa, zb - za) * i / N8]);
    strip(bPlaster, line(bx0, bzF + 0.01, bx1, bzF + 0.01), [0, 0, 1], 4.15);
    strip(bPlaster, line(bx1 + 0.001, bzF, bx1 + 0.001, bzB), [1, 0, 0], top - 0.01);
    strip(bPlaster, line(bx0 - 0.001, bzB, bx0 - 0.001, bzF), [-1, 0, 0], top - 0.01);
    strip(bBrick, line(bx1, bzB - 0.001, bx0, bzB - 0.001), [0, 0, -1], top - 0.01);
    // a thin red-gold frieze line along the top of the lime band
    box(bFascia, 11, underY(G, 11, bzF) - 0.06, bzF + 0.03, bx1 - bx0, 0.1, 0.04);
    // square stone pillars with gold lines and a red couplet strip, base and capital, up to the lower eave
    const pz = -4.62;
    for (const x of [8.0, 14.0]) {
      const yt = underY(G2, x, pz) + 0.01;
      box(bPlaster, x, (py + yt) / 2, pz, 0.42, yt - py, 0.42, { ao: [0.6, 1] });   // round 4: lime-washed shaft
      box(bQuay, x, py + 0.13, pz, 0.56, 0.26, 0.56);
      box(bQuay, x, yt - 0.1, pz, 0.52, 0.16, 0.52);
      for (const dx of [-0.14, 0.14]) box(bBrass, x + dx, (py + 0.3 + yt - 0.2) / 2, pz + 0.213, 0.025, yt - py - 0.5, 0.008);
      box(bFascia, x, (py + yt) / 2 - 0.1, pz + 0.214, 0.17, yt - py - 0.9, 0.008);
      // timber bracket toward the door, with a brace, holding a red lantern
      const s = x < 11 ? 1 : -1, ay = 3.45, ax0 = x + s * 0.21, ax1 = x + s * 0.95;
      box(bTimber, (ax0 + ax1) / 2, ay, pz, Math.abs(ax1 - ax0), 0.09, 0.1);
      cyl(bTimber, new THREE.Vector3(ax0, ay - 0.5, pz), new THREE.Vector3(x + s * 0.7, ay - 0.04, pz), 0.03, 0.03, 6);
      box(bBrass, x + s * 0.85, ay - 0.06, pz, 0.03, 0.05, 0.03);
      addSupport([new THREE.Vector3(ax0, ay - 0.05, pz), new THREE.Vector3(ax1, ay - 0.05, pz)]);
      addLantern(new THREE.Vector3(x + s * 0.85, ay - 0.08, pz), { group: 'gate', shape: 'round', color: 'red', scale: 1.4, swayGain: 0.6 });
    }
    colliders.push({ name: 'gate', box: new THREE.Box3(new THREE.Vector3(G.cx - G2.w / 2, 0, -9.4), new THREE.Vector3(G.cx + G2.w / 2, G.yE + G.H + 0.8, -3.7)) });

    sweptRoof(G2, 0.3, true);   // lower skirt: its inner band is hidden inside the hall walls
    sweptRoof(G, 0, true);
    stats.cornerLiftRatio = (gY(1, 1) - G.yE) / Math.max(1e-6, gY(0, 1) - G.yE);
    stats.lowerCornerLiftRatio = (gYo(G2, 1, 1) - G2.yE) / Math.max(1e-6, gYo(G2, 0, 1) - G2.yE);
    stats.sweptRoofs++;
    // ridge: mortar body with a glazed cap roll; raised ends
    const yRg = G.yE + G.H, xr0 = gX(-G.ridge), xr1 = gX(G.ridge);
    box(bMortar, G.cx, yRg + 0.08, G.cz, xr1 - xr0 + 0.3, 0.3, 0.3, { ao: [0.8, 1] });
    // round 4: lime highlight lines on the ridge body (top edge and a band on the front face)
    box(bPlaster, G.cx, yRg + 0.235, G.cz, xr1 - xr0 + 0.34, 0.03, 0.34);
    box(bPlaster, G.cx, yRg + 0.02, G.cz + 0.155, xr1 - xr0 + 0.3, 0.07, 0.02);
    // gold-trimmed red fascia board across the lime band, and the hall's name plaque above it
    {
      const yb = 4.45, zb = bzF + 0.05;
      box(bFascia, 11, yb, zb, bx1 - bx0 - 0.1, 0.34, 0.08);
      for (const dy of [-0.17, 0.17]) box(bBrass, 11, yb + dy, zb + 0.045, bx1 - bx0 - 0.1, 0.035, 0.02);
      for (let x = bx0 + 0.45; x < bx1 - 0.3; x += 0.62) box(bBrass, x, yb, zb + 0.045, 0.1, 0.1, 0.012);
      // plaque kept under the main eave's sight line from the quay camera (its top was cut at 5.12 m)
      const pw = 2.3, ph = 0.62, py0 = 5.0, pz0 = bzF + 0.1;
      box(bBrass, 11, py0, pz0, pw + 0.16, ph + 0.16, 0.06);
      box(bTimber, 11, py0, pz0 + 0.031, pw + 0.04, ph + 0.04, 0.005);
      const c = canvas(1184, 320), g = c.getContext('2d');   // 3.7 : 1, the plaque's aspect
      const grd = g.createLinearGradient(0, 0, 0, 320); grd.addColorStop(0, '#3a0d0a'); grd.addColorStop(0.5, '#5a1610'); grd.addColorStop(1, '#2e0a08');
      g.fillStyle = grd; g.fillRect(0, 0, 1184, 320);
      g.strokeStyle = '#d8a84a'; g.lineWidth = 10; g.strokeRect(18, 18, 1148, 284); g.lineWidth = 3; g.strokeRect(38, 38, 1108, 244);
      g.fillStyle = '#f0c260'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '700 168px "Times New Roman", Cambria, "Palatino Linotype", "Noto Serif", "DejaVu Serif", serif';
      g.fillText('HỘI QUÁN', 592, 176);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; ownedTex.add(tex);
      const pm = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.45, metalness: 0.1 });
      pm.name = 'town-gate-plaque'; ownedMats.add(pm);
      const plaque = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), pm);
      plaque.name = 'town-gate-plaque'; plaque.position.set(11, py0, pz0 + 0.036);
      plaque.matrixAutoUpdate = false; plaque.updateMatrix(); root.add(plaque);
      stats.gatePlaque = 1;
    }
    tube(bGreen, [new THREE.Vector3(xr0 - 0.15, yRg + 0.25, G.cz), new THREE.Vector3(G.cx, yRg + 0.25, G.cz), new THREE.Vector3(xr1 + 0.15, yRg + 0.25, G.cz)], () => 0.08, QL ? 10 : 6, { n: 6 });
    for (const [x, s] of [[xr0 - 0.12, -1], [xr1 + 0.12, 1]]) {
      tube(bMortar, [new THREE.Vector3(x, yRg + 0.1, G.cz), new THREE.Vector3(x + s * 0.18, yRg + 0.3, G.cz), new THREE.Vector3(x + s * 0.32, yRg + 0.62, G.cz), new THREE.Vector3(x + s * 0.22, yRg + 0.78, G.cz)], (t) => 0.13 * (1 - 0.6 * t), 8, { n: 10 });
    }
    // dragon silhouettes on the ridge facing a flaming pearl
    const dragon = () => {
      const N = 30, topL = [], botL = [];
      for (let i = 0; i <= N; i++) {
        const t = i / N, x = 0.2 + t * 1.15;
        const y = 0.22 + 0.11 * Math.sin(t * Math.PI * 2.3 + 0.5) + 0.16 * t * t;
        const th = 0.08 * (1 - 0.7 * t) + 0.012;
        topL.push([x, y + th]); botL.push([x, y - th]);
      }
      const pts = [[0.19, botL[0][1]], [0.1, 0.2], [0.0, 0.22], [0.05, 0.27], [0.0, 0.32], [0.1, 0.38], [0.15, 0.5], [0.19, 0.41], [0.22, 0.45], [0.19, topL[0][1]]];
      topL.forEach((p, i) => { pts.push(p); if (i % 4 === 2 && i < N - 2) { const q2 = topL[i + 1]; pts.push([(p[0] + q2[0]) / 2, (p[1] + q2[1]) / 2 + 0.07]); } });
      const e = topL[N];
      pts.push([e[0] + 0.08, e[1] + 0.12], [e[0] + 0.02, e[1] + 0.2], [e[0] - 0.02, e[1] + 0.08]);
      for (let i = N; i >= 0; i--) pts.push(botL[i]);
      const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1])));
      return new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: false, curveSegments: 2 });
    };
    for (const s of [1, -1]) {
      const m = new THREE.Matrix4().makeTranslation(G.cx + s * 0.12, yRg + 0.3, G.cz - 0.03).multiply(new THREE.Matrix4().makeScale(s, 1, 1));
      appendGeometry(bGreen, dragon(), m);
    }
    lathe(bFascia, [[0, 0], [0.07, 0.04], [0.12, 0.13], [0.11, 0.2], [0.05, 0.26], [0, 0.28]], 14, { m: new THREE.Matrix4().makeTranslation(G.cx, yRg + 0.3, G.cz) });
    tube(bFascia, [new THREE.Vector3(G.cx, yRg + 0.55, G.cz), new THREE.Vector3(G.cx + 0.05, yRg + 0.7, G.cz), new THREE.Vector3(G.cx - 0.02, yRg + 0.85, G.cz)], (t) => 0.05 * (1 - t) + 0.005, 6, { n: 6 });
    // boundary walls between the row and the gate, and from the gate to the right fillers
    box(bBrick, 6.6, 1.15, -5.0, 1.2, 2.3, 0.3);
    box(bMortar, 6.6, 2.34, -5.0, 1.3, 0.08, 0.38);
    box(bBrick, 15.4, 1.15, -5.0, 1.2, 2.3, 0.3);
    box(bMortar, 15.4, 2.34, -5.0, 1.3, 0.08, 0.38);
  }

  // gate ridge vs the taller of its two neighbouring shophouse ridges (h5 on the left, the first filler on the right)
  const gateRidge = (() => {
    const right = Object.entries(built).find(([id, b]) => /^f\d/.test(id) && fillers[+id.slice(1)] && fillers[+id.slice(1)].x0 === 16);
    const nb = Math.max(built.h5.roof.yR, right ? right[1].roof.yR : 0), gate = G.yE + G.H;
    return { gate, nb, ratio: gate / nb };
  })();

  // ---------------------------------------------------------------- quay, paving, steps, far bank wall
  const X0 = -62, X1 = 32;
  const stepX0 = -6.6, stepX1 = -3.0, stepZ = 1.1, nSteps = 6;
  {
    quad(bPave, [X0, 0, -0.42], [X1, 0, -0.42], [X1, 0, -4.0], [X0, 0, -4.0], { facing: [0, 1, 0], u0: X0 });
    quad(bPave, [stepX0 - 0.05, 0, 0.05], [stepX0 + 1.3, 0, 0.05], [stepX0 + 1.3, 0, -0.42], [stepX0 - 0.05, 0, -0.42], { facing: [0, 1, 0], u0: stepX0 });
    quad(bPave, [X0, 0, -4.0], [X1, 0, -4.0], [X1, 0, -20], [X0, 0, -20], { facing: [0, 1, 0], u0: X0 });  // under/behind houses
    // quay wall face and coping stones (gap where the steps go down)
    quad(bQuay, [X0, -2.2, 0.05], [X1, -2.2, 0.05], [X1, 0, 0.05], [X0, 0, 0.05], { facing: [0, 0, 1], u0: X0, v0: -2.2 });
    const cr = stream('coping');
    for (let x = X0; x < X1 - 0.1;) {
      const len = 0.5 + cr() * 0.4;
      const xc = x + len / 2;
      if (!(xc > stepX0 - 0.05 && xc < stepX0 + 1.3)) box(bQuay, xc, 0.05 + (cr() - 0.5) * 0.012, -0.15, len - 0.012, 0.1, 0.53, { skip: 'ny', ao: [0.8, 1] });
      x += len;
    }
    // round 5: stone courses on the wall face: staggered dressed blocks, 2-4.5 cm proud with 2 cm joints, so each
    // course's top edge catches the lantern light; the coping above overhangs them. A dark wet slime band at the
    // waterline runs along the wall and round the steps' front, so the steps read as stone set against the wall.
    const qr = stream('quayCourses');
    const courses = [[-0.04, -0.43], [-0.46, -0.83], [-0.86, -1.24]];
    courses.forEach(([ya, yb], ci) => {
      for (let x = X0 + (ci % 2) * 0.35; x < X1 - 0.1;) {
        const len = 0.55 + qr() * 0.5, xc = x + len / 2, pr = 0.02 + qr() * 0.025;
        if (!(xc > stepX0 - 0.3 && xc < stepX1 && ya < -0.18 * (Math.floor((xc - stepX0) / ((stepX1 - stepX0) / nSteps)) + 1))) {
          box(bQuay, xc, (ya + yb) / 2 + (qr() - 0.5) * 0.01, 0.05 + pr / 2, len - 0.02, ya - yb - 0.02, pr, { skip: 'nz' });
          stats.quayBlocks = (stats.quayBlocks || 0) + 1;
        }
        x += len;
      }
    });
    // round 7 (the user: moss hard to see): the band has volume, 4 rows bulging 1.5-4.5 cm off the wall in lumpy cushions
    // every ~15 cm (flush at the water and at its wavy top edge), so the moss shades and catches the lantern light
    const slime = (xa, xb, z, cap = 9) => { const n = Math.max(2, Math.ceil((xb - xa) / 0.15)); appendMesh(bBark, gridData(n, 3, (i, j) => {
      const x = lerp(xa, xb, i / n), top = Math.min(cap, -0.9 + 0.06 * Math.sin(x * 2.3) + 0.04 * Math.sin(x * 5.1 + 1));
      const bulge = (0.03 + 0.015 * Math.sin(x * 13.7) * Math.sin(x * 4.1 + 2)) * Math.sin(Math.PI * j / 3) * (0.75 + 0.25 * Math.sin(x * 29 + j));
      return [x, lerp(-1.16, top, j / 3), z + bulge, x, j / 3, 1];
    }), { facing: [0, 0, 1] }); };
    slime(X0, stepX0 - 0.3, 0.098); slime(stepX1, X1, 0.098);
    { const run = (stepX1 - stepX0) / nSteps; for (let k = 0; k < nSteps; k++) { const cap = -0.18 * (k + 1) - 0.03; if (cap > -1.14) slime(stepX0 + k * run, stepX0 + (k + 1) * run, stepZ + 0.056, cap); } slime(stepX0 - 0.3, stepX0, stepZ + 0.056); }
    // steps run along the wall from the quay down into the water
    const run = (stepX1 - stepX0) / nSteps;
    for (let k = 0; k < nSteps; k++) {
      const yTop = -0.18 * (k + 1), xa = stepX0 + k * run;
      box(bQuay, xa + run / 2, (yTop - 2.2) / 2, stepZ / 2 + 0.05, run, yTop + 2.2, stepZ, { skip: 'ny', ao: [0.55, 1] });
    }
    box(bQuay, stepX0 - 0.15, -1.1, stepZ / 2 + 0.05, 0.3, 2.2, stepZ, { skip: 'ny' });  // end wall at the top
    colliders.push({ name: 'steps', box: new THREE.Box3(new THREE.Vector3(stepX0 - 0.3, -2.2, 0.05), new THREE.Vector3(stepX1, 0, stepZ + 0.05)) });
    // mooring rings on the coping
    for (const x of [-11.4, -7.6, -1.6, 2.6]) tube(bWire, [new THREE.Vector3(x - 0.06, 0.1, 0.02), new THREE.Vector3(x, 0.16, 0.06), new THREE.Vector3(x + 0.06, 0.1, 0.02)], () => 0.012, 6, { n: 6 });
    // far bank: wall and ground
    quad(bFar, [X0 - 30, -2.2, 31], [X0 - 30, 0.4, 31], [20, 0.4, 31], [20, -2.2, 31], { facing: [0, 0, -1], rgb: [0.11, 0.1, 0.09] });
    quad(bFar, [X0 - 30, 0.4, 31], [X0 - 30, 0.4, 50], [20, 0.4, 50], [20, 0.4, 31], { facing: [0, 1, 0], rgb: [0.13, 0.12, 0.11] });
  }

  // ---------------------------------------------------------------- people and bicycles on the quay (round 5)
  // Stylized low-poly silhouettes for scale (critic: "empty quay"): a walker under a red paper umbrella, a street
  // vendor under a conical hat with a carrying pole and two baskets, a cyclist in a rain cape and conical hat, a
  // second walker under a pale umbrella by the gate, and a bicycle parked by the gate wall. Merged into existing
  // material buckets (no extra draw calls), lit by the shop and lantern lights like the rest of the street; kept off the
  // lantern shop's front (x -3.5..2.5) so the focal window stays clear.
  const bTeal = B('shutterTeal'), bGreenS = B('shutterGreen');
  const people = [];
  const figM = (x, z, yaw) => new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 0, z);
  const PT = (M, x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(M);
  // cone / disc canopy over a point (umbrella, conical hat): top and underside, scalloped edge for umbrellas
  function umbrellaTop(b, M, cx, cy, cz, r, hgt, scallop) {
    const m = M.clone().multiply(new THREE.Matrix4().makeTranslation(cx, cy, cz));
    const prof = [[r, 0], [r * 0.55, hgt * 0.62], [0.0, hgt]];
    const rFn = scallop ? (a, j) => (j === 0 ? 1 - 0.06 * (0.5 + 0.5 * Math.cos(a * 8)) : 1) : undefined;
    appendMesh(b, latheData(prof, scallop ? 16 : 14, { m, rFn }), { facing: [0, 1, 0] });
    appendMesh(b, latheData(prof.map(([pr, py]) => [pr * 0.99, py - 0.012]), scallop ? 16 : 14, { m, rFn }), { facing: [0, -1, 0] });
  }
  function head(M, x, y, z, s) {
    lathe(bPlankL, [[0, y - 0.11 * s], [0.06 * s, y - 0.1 * s], [0.095 * s, y - 0.03 * s], [0.09 * s, y + 0.04 * s], [0.055 * s, y + 0.1 * s], [0, y + 0.115 * s]], 8, { m: M.clone().multiply(new THREE.Matrix4().makeTranslation(x, 0, z)) });
    lathe(bTimber, [[0.098 * s, y + 0.0], [0.09 * s, y + 0.05 * s], [0.06 * s, y + 0.105 * s], [0, y + 0.122 * s]], 8, { m: M.clone().multiply(new THREE.Matrix4().makeTranslation(x - 0.01, 0, z - 0.012)) });   // hair
  }
  // standing / walking person in local space (feet at the origin, facing local +z); returns the hand point
  function person(M, o) {
    const s = o.h / 1.62, st = o.stride || 0, top = o.top, legs = o.legs || bTimber;
    for (const sd of [-1, 1]) {
      const fz = st * sd * 0.2 * s, hip = PT(M, sd * 0.085 * s, 0.82 * s, 0), foot = PT(M, sd * 0.095 * s, 0.05, fz);
      cyl(legs, foot, hip, 0.05 * s, 0.075 * s, 6);
      box(bTimber, sd * 0.095 * s, 0.035, fz + 0.04, 0.09, 0.07, 0.24, { m: M });
    }
    lathe(top, [[0.16 * s, 0.78 * s], [0.175 * s, 0.98 * s], [0.19 * s, 1.24 * s], [0.17 * s, 1.36 * s], [0.07 * s, 1.42 * s]], 8, { m: M });
    head(M, 0, 1.53 * s, 0.01, s);
    // free arm down at the side
    cyl(top, PT(M, -0.2 * s, 1.33 * s, 0), PT(M, -0.23 * s, 0.98 * s, -st * 0.12), 0.045 * s, 0.05 * s, 6);
    cyl(bPlankL, PT(M, -0.23 * s, 0.98 * s, -st * 0.12), PT(M, -0.22 * s, 0.84 * s, -st * 0.14), 0.035 * s, 0.032 * s, 5);
    return s;
  }
  function bicycle(M, o = {}) {
    const R = 0.33, wb = 0.53, fb = bWire;
    for (const wx of [-wb, wb]) {
      const pts = []; for (let i = 0; i <= 18; i++) { const a = (i / 18) * TAU; pts.push(PT(M, wx + R * Math.cos(a), R + R * Math.sin(a), 0)); }
      tube(fb, pts, () => 0.02, 4, { n: 24 });
      cyl(fb, PT(M, wx, R, -0.035), PT(M, wx, R, 0.035), 0.028, 0.028, 6, { caps: true });
      cyl(bPlankL, PT(M, wx - 0.24, R + 0.26, 0), PT(M, wx + 0.24, R + 0.26, 0), 0.012, 0.012, 4);   // mudguard line
    }
    const rear = PT(M, -wb, R, 0), front = PT(M, wb, R, 0), seat = PT(M, -0.2, 0.9, 0), crank = PT(M, -0.04, 0.31, 0), hd = PT(M, 0.36, 0.93, 0);
    for (const [a, b] of [[rear, seat], [rear, crank], [crank, seat], [seat, hd], [crank, hd], [front, hd]]) cyl(fb, a, b, 0.017, 0.017, 5);
    cyl(fb, hd, PT(M, 0.32, 1.06, 0), 0.016, 0.016, 5);
    cyl(fb, PT(M, 0.3, 1.06, -0.25), PT(M, 0.3, 1.06, 0.25), 0.015, 0.015, 5);
    box(bTimber, -0.21, 0.93, 0, 0.24, 0.05, 0.1, { m: M });
    if (o.basket) { box(bPlankL, wb + 0.04, 0.98, 0, 0.32, 0.2, 0.36, { m: M, skip: 'py' }); box(bFascia, wb + 0.04, 1.05, 0, 0.26, 0.08, 0.3, { m: M }); }
    if (o.stand) cyl(fb, crank, PT(M, -0.1, 0.0, 0.16), 0.012, 0.012, 4);
  }
  {
    // 1. walker under a red paper umbrella, in front of the ceramics shop, heading right
    let M = figM(-5.3, -1.9, 80 * DEG), s = person(M, { h: 1.6, top: bTeal, stride: 1 });
    cyl(bTeal, PT(M, 0.2 * s, 1.33 * s, 0), PT(M, 0.16 * s, 1.12 * s, 0.22), 0.045, 0.05, 6);
    cyl(bWire, PT(M, 0.12, 1.08, 0.24), PT(M, 0.05, 2.05, 0.1), 0.012, 0.012, 4);
    umbrellaTop(bFascia, M, 0.05, 1.86, 0.1, 0.55, 0.3, true);
    people.push({ kind: 'walker', p: new THREE.Vector3(-5.3, 0, -1.9) });
    // 2. vendor under a conical hat with a carrying pole and two baskets, in front of the tailor
    M = figM(4.2, -1.75, -12 * DEG); s = person(M, { h: 1.55, top: bPlankD, legs: bTimber });
    umbrellaTop(bPaper, M, 0, 1.6 * s, 0.01, 0.25, 0.2, false);
    cyl(bPlankL, PT(M, -0.8, 1.36 * s, 0.02), PT(M, 0.8, 1.36 * s, 0.02), 0.02, 0.02, 5);
    cyl(bPlankD, PT(M, 0.2 * s, 1.33 * s, 0), PT(M, 0.32, 1.38 * s, 0.1), 0.045, 0.045, 6);
    for (const sd of [-1, 1]) {
      const bx = sd * 0.72;
      for (const [dx, dz] of [[-0.12, 0], [0.08, 0.1], [0.08, -0.1]]) cyl(bWire, PT(M, bx, 1.35 * s, 0.02), PT(M, bx + dx * 1.4, 0.47, dz * 1.4), 0.006, 0.006, 3);
      lathe(bPlankL, [[0, 0.12], [0.17, 0.13], [0.22, 0.3], [0.24, 0.45], [0.235, 0.47]], 10, { m: M.clone().multiply(new THREE.Matrix4().makeTranslation(bx, 0, 0.02)) });
      for (let k = 0; k < 5; k++) { const a = k * 1.3; lathe(k % 2 ? bFascia : bGreenS, [[0, 0], [0.06, 0.03], [0.065, 0.07], [0, 0.11]], 6, { m: M.clone().multiply(new THREE.Matrix4().makeTranslation(bx + 0.1 * Math.cos(a), 0.4, 0.02 + 0.1 * Math.sin(a))) }); }
    }
    people.push({ kind: 'vendor', p: new THREE.Vector3(4.2, 0, -1.75) });
    // 3. cyclist in a rain cape and conical hat, riding left between the tailor and the gate
    M = figM(8.9, -1.3, Math.PI + 8 * DEG); bicycle(M, { basket: true });
    for (const sd of [-1, 1]) {
      const hip = PT(M, -0.18, 0.95, sd * 0.1), knee = PT(M, 0.08, 0.66 + sd * 0.06, sd * 0.13), ped = PT(M, -0.04 + sd * 0.14, 0.31 - sd * 0.12, sd * 0.13);
      cyl(bTimber, hip, knee, 0.07, 0.055, 6); cyl(bTimber, knee, ped, 0.05, 0.04, 6);
    }
    cyl(bGreenS, PT(M, -0.22, 0.86, 0), PT(M, 0.0, 1.42, 0), 0.42, 0.1, 10);   // rain cape (cone over the shoulders)
    for (const sd of [-1, 1]) cyl(bGreenS, PT(M, -0.02, 1.36, sd * 0.15), PT(M, 0.3, 1.07, sd * 0.24), 0.045, 0.04, 5);
    head(M, 0.03, 1.55, 0, 1);
    umbrellaTop(bPaper, M, 0.03, 1.6, 0, 0.25, 0.2, false);
    people.push({ kind: 'cyclist', p: new THREE.Vector3(8.9, 0, -1.3) });
    // 4. walker under a pale umbrella, coming from the gate toward the quay
    M = figM(13.4, -2.4, -30 * DEG); s = person(M, { h: 1.66, top: bPlaster, stride: 0.6 });
    cyl(bPlaster, PT(M, 0.2 * s, 1.33 * s, 0), PT(M, 0.15 * s, 1.14 * s, 0.22), 0.045, 0.05, 6);
    cyl(bWire, PT(M, 0.12, 1.1, 0.24), PT(M, 0.04, 2.1, 0.08), 0.012, 0.012, 4);
    umbrellaTop(bPaper, M, 0.04, 1.92, 0.08, 0.56, 0.3, true);
    people.push({ kind: 'walker', p: new THREE.Vector3(13.4, 0, -2.4) });
    // 5. a bicycle parked on its stand by the gate wall, basket of flowers
    M = figM(6.65, -3.2, 12 * DEG); bicycle(M, { basket: true, stand: true });
    people.push({ kind: 'parkedBicycle', p: new THREE.Vector3(6.65, 0, -3.2) });
    for (const q of people) colliders.push({ name: 'person-' + q.kind + '-' + people.indexOf(q), box: new THREE.Box3().setFromCenterAndSize(q.p.clone().setY(1.0), new THREE.Vector3(q.kind === 'walker' ? 1.0 : 1.5, 2.0, q.kind === 'walker' ? 1.0 : 0.8)) });
  }

  // ---------------------------------------------------------------- far bank (An Hoi): low lit shophouses
  // Round 7 (the user: the far bank is now in frame, ~34 m from the quay): readable low shophouses instead of flat
  // silhouettes. Each house: a lime-washed front in its own colour (lit material: moon, sky and the bank's own lights),
  // dark tile roof, a sloped pentroof on two posts, an open shop front with a warm room (glow, brighter at the top under
  // the ceiling lamp, a dark counter across it) or closed plank doors, lantern pairs under the pentroof, upper windows
  // lit or shuttered. The cafe under the neon sign (layout.farBank.signPos, sign drawn by screens.js) is a wide lit
  // storefront with tables and stools outside and pendant lamps inside. Its lanterns and shop fronts light the facades
  // and pavement through farLights (materials' farFacade, up to 40, nearest the cafe first). Street trees on the far
  // quay, two with lanterns. All in two buckets (bFar lit, bGlow sources): no new draw calls.
  const signPos = new THREE.Vector3(-28, 3.2, 33.6);
  const farLights = [];
  {
    const r = stream('farbank');
    const WALL = [[0.6, 0.4, 0.09], [0.58, 0.5, 0.33], [0.46, 0.45, 0.4], [0.33, 0.4, 0.38], [0.52, 0.3, 0.1]];
    const ROOF = [0.07, 0.05, 0.04], TIMBER = [0.09, 0.05, 0.028], TREE_C = [0.035, 0.055, 0.03], ZF = 34;
    const glowQuad = (x0, x1, y0, y1, z, top, bot) => appendMesh(bGlow, { pos: [x1, y0, z, x0, y0, z, x0, y1, z, x1, y1, z], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3], col: [...bot, ...bot, ...top, ...top] }, { facing: [0, 0, -1] });
    const lanternAt = (lx, ly, lz, c, s = 1) => appendGeometry(bGlow, new THREE.SphereGeometry(0.15 * s, 8, 6), new THREE.Matrix4().makeTranslation(lx, ly, lz).multiply(new THREE.Matrix4().makeScale(1, 1.3, 1)), c);
    let x = -92;
    while (x < 12) {
      const w = 4 + r() * 3.5;
      const sign = x <= -24 && x + w >= -32;
      const hgt = sign ? Math.max(4.8, 3.6 + r() * 2.5) : 2.8 + r() * 3.4;
      const wc = WALL[Math.floor(r() * WALL.length)], xm = x + w / 2;
      box(bFar, xm, 0.4 + hgt / 2, 37, w - 0.05, hgt, 6, { skip: 'ny', rgb: wc });
      prismX(bFar, x - 0.25, x + w + 0.2, [[33.5, hgt + 0.4], [37, hgt + 0.4 + 1.5 + r() * 0.5], [40.5, hgt + 0.4]], { rgb: ROOF });
      // pentroof (front edge lower) on two timber posts
      // (the cafe has none: its 4 x 2 m sign board, y 2.2-4.2 at z 33.6, is the fascia)
      if (!sign) {
        box(bFar, xm, 0, 0, w - 0.2, 0.08, 1.2, { rgb: ROOF, m: new THREE.Matrix4().makeRotationX(-0.33).setPosition(0, 3.05, ZF - 0.55) });
        for (const px of [x + 0.3, x + w - 0.3]) box(bFar, px, 1.65, ZF - 1.0, 0.12, 2.5, 0.12, { rgb: TIMBER });
      }
      const open = sign || r() < 0.75, ow = sign ? w - 1.0 : Math.min(w - 1.2, 1.8 + r() * 1.6);
      if (open) {
        const it = sign ? 0.8 : 0.32 + r() * 0.36, tone = sign ? [1.0, 0.74, 0.46] : (r() < 0.2 ? [1.0, 0.88, 0.72] : [1.0, 0.6, 0.3]);
        glowQuad(xm - ow / 2, xm + ow / 2, 0.45, sign ? 2.15 : 2.6, ZF - 0.01, tone.map((c) => c * it), tone.map((c) => c * it * 0.5));
        box(bFar, xm, 0.85, ZF - 0.04, ow * (sign ? 0.45 : 0.7), 0.9, 0.05, { rgb: TIMBER });   // counter across the room
        farLights.push([xm, 1.5, ZF - 0.45, (sign ? 13 : 4.2) * it, ...tone]);   // same cd as before the glow was toned down
      } else box(bFar, xm, 1.5, ZF - 0.03, ow, 2.2, 0.05, { rgb: TIMBER });   // closed plank doors
      if (!sign && r() < 0.7) {
        const lc = r() < 0.65 ? [2.2, 0.5, 0.25] : [2.1, 1.6, 0.9];
        for (const lx of [x + 0.75, x + w - 0.75]) { lanternAt(lx, 2.45, ZF - 0.8, lc); box(bFar, lx, 2.78, ZF - 0.8, 0.015, 0.32, 0.015, { rgb: TIMBER }); }
        farLights.push([xm, 2.45, ZF - 0.8, 2.6, lc[0] / 2.2, lc[1] / 2.2, lc[2] / 2.2]);
      }
      if (hgt > 4.4) {
        const nW = 1 + Math.floor(r() * 3);
        for (let k = 0; k < nW; k++) {
          const wx = x + (w * (k + 0.5)) / nW, wy = 3.75 + r() * 0.3;
          if (sign && Math.abs(wx - signPos.x) < 2.2) continue;
          if (r() < 0.45) { const it = 0.5 + r() * 0.7; glowQuad(wx - 0.35, wx + 0.35, wy, wy + 0.85, ZF - 0.01, [it, it * 0.62, it * 0.3], [it * 0.8, it * 0.48, it * 0.22]); }
          else box(bFar, wx, wy + 0.42, ZF - 0.03, 0.8, 0.9, 0.05, { rgb: r() < 0.5 ? [0.08, 0.2, 0.18] : TIMBER });   // shutters
        }
      }
      if (sign) {   // the cafe: tables and stools on the pavement, pendant lamps inside, the sign's pink spill
        for (let k = 0; k < 3; k++) {
          const tx = xm - 1.6 + k * 1.6, tz = ZF - 1.7 - (k % 2) * 0.3;
          box(bFar, tx, 1.12, tz, 0.6, 0.04, 0.6, { rgb: TIMBER }); box(bFar, tx, 0.77, tz, 0.06, 0.7, 0.06, { rgb: TIMBER });
          for (const sx of [-0.5, 0.5]) box(bFar, tx + sx, 0.62, tz, 0.3, 0.44, 0.3, { rgb: [0.25, 0.08, 0.05] });
        }
        for (let k = 0; k < 3; k++) lanternAt(xm - 1.4 + k * 1.4, 1.85, ZF - 0.08, [2.4, 1.9, 1.2], 0.6);
        farLights.push([signPos.x, signPos.y - 0.2, signPos.z - 0.4, 3.2, 1.0, 0.35, 0.66]);
        farLights.push([xm, 1.2, ZF - 1.8, 2.0, 1.0, 0.8, 0.55]);
      }
      x += w + (r() < 0.18 ? 2 + r() * 4 : 0);
    }
    // trees behind the far row and behind the near row (lit material, dark leaf green)
    const blob = (cx, cy, cz, rad, b, c = TREE_C) => appendGeometry(b, new THREE.IcosahedronGeometry(rad, 1), new THREE.Matrix4().makeTranslation(cx, cy, cz).multiply(new THREE.Matrix4().makeScale(1.2, 0.8 + r() * 0.3, 1)), c);
    for (let k = 0; k < 16; k++) { const rad = 2 + r() * 1.6; blob(-88 + k * 6.3 + r() * 3, 0.4 + rad * 1.1 + r() * 1.5, 41 + r() * 4, rad, bFar); }
    for (let k = 0; k < 10; k++) { const rad = 3 + r() * 2; blob(-50 + k * 8 + r() * 4, rad * 0.75 + r() * 1.5, -24 - r() * 8, rad, bFar); }
    // street trees on the far quay (none in front of the cafe), two hung with lanterns
    [[-46, 1], [-38, 0], [-17, 1], [-9, 0], [-1, 0]].forEach(([tx, lan]) => {
      box(bFar, tx, 1.6, 32.3, 0.22, 2.4, 0.22, { rgb: [0.06, 0.045, 0.035] });
      const rad = 1.3 + r() * 0.4;
      blob(tx, 2.7 + rad * 0.7, 32.3, rad, bFar);
      if (lan) for (const dx of [-0.7, 0.1, 0.8]) { lanternAt(tx + dx, 2.1 + r() * 0.3, 30.8, [2.2, 0.5, 0.25]); farLights.push([tx + dx, 2.2, 30.8, 1.6, 1.0, 0.25, 0.12]); }
    });
    // lantern dots strung along the far quay
    const cols = [[2.2, 0.45, 0.25], [2.0, 1.4, 0.5], [2.1, 1.9, 1.5], [0.6, 1.8, 1.2], [2.0, 0.6, 1.4]];
    for (let k = 0; k < (QL ? 90 : 50); k++) {
      const lx = -88 + r() * 96, ly = 2.0 + r() * 1.6, s = 0.14 + r() * 0.1, c = cols[Math.floor(r() * (r() < 0.6 ? 2 : cols.length))];
      quad(bGlow, [lx + s, ly, 32.9], [lx - s, ly, 32.9], [lx - s, ly + s * 1.4, 32.9], [lx + s, ly + s * 1.4, 32.9], { rgb: c, facing: [0, 0, -1] });
    }
    // the 40 lights nearest the cafe go to the far-bank material (the others are off screen in the far-bank view)
    farLights.sort((a, b) => Math.abs(a[0] - signPos.x) - Math.abs(b[0] - signPos.x));
    const fm = M('farFacade'), FU = fm.userData && fm.userData.tbUniforms;
    if (FU) farLights.slice(0, FU.uFarL.value.length).forEach((l, i) => { FU.uFarL.value[i].set(l[0], l[1], l[2], l[3]); FU.uFarC.value[i].set(l[4], l[5], l[6]); });
    stats.farLights = Math.min(farLights.length, FU ? FU.uFarL.value.length : 0);
  }

  // ---------------------------------------------------------------- street tree, roots, lantern wires
  const TREE = new THREE.Vector3(-8, 0, -1.2);
  {
    const tr = stream('tree');
    // stone tree pit kerb
    for (const [dx, dz, w, d] of [[0, -0.6, 1.3, 0.1], [0, 0.6, 1.3, 0.1], [-0.6, 0, 0.1, 1.1], [0.6, 0, 0.1, 1.1]]) box(bQuay, TREE.x + dx, 0.05, TREE.z + dz, w, 0.1, d);
    const mossCol = (t, ny) => 0.75 + 0.25 * Math.max(0, ny);
    const trunk = [new THREE.Vector3(-8, -0.05, -1.2), new THREE.Vector3(-8.08, 1.2, -1.24), new THREE.Vector3(-7.92, 2.3, -1.12), new THREE.Vector3(-8.12, 3.3, -1.28), new THREE.Vector3(-8.1, 3.75, -1.3)];
    tube(bBark, trunk, (t) => 0.24 - 0.11 * t + 0.07 * Math.max(0, 1 - t * 8), QL ? 12 : 9, { step: 0.2, colFn: mossCol });
    const branches = [
      [[-8.1, 3.1, -1.22], [-7.5, 3.95, -1.3], [-6.8, 4.55, -1.2]],
      [[-8.12, 3.35, -1.26], [-8.85, 4.05, -1.0], [-9.4, 4.55, -0.8]],
      [[-8.12, 3.55, -1.3], [-8.05, 4.55, -1.6], [-7.85, 5.5, -1.9]],
      [[-8.0, 2.85, -1.15], [-7.65, 3.6, -0.45], [-7.35, 4.25, 0.25]],
      [[-8.1, 3.7, -1.3], [-8.6, 4.8, -1.4], [-9.0, 5.7, -1.5]],
      [[-8.1, 3.4, -1.3], [-8.7, 3.95, -2.0], [-9.3, 4.35, -2.5]],
      [[-8.05, 3.0, -1.2], [-8.6, 3.75, -0.4], [-9.05, 4.15, 0.3]],
      [[-8.05, 3.3, -1.32], [-7.6, 3.95, -1.95], [-7.0, 4.4, -2.4]],
    ];
    const tips = [];
    branches.forEach((bp, i) => {
      const pts = bp.map((p) => new THREE.Vector3(...p));
      tube(bBark, pts, (t) => 0.1 - 0.065 * t, QL ? 8 : 6, { step: 0.2, colFn: mossCol });
      tips.push(pts[pts.length - 1]); addSupport(pts);
      // twigs
      for (let k = 0; k < 2; k++) {
        const a = pts[2].clone(), d = new THREE.Vector3(tr() - 0.5, 0.6 + tr() * 0.4, tr() - 0.5).normalize();
        const tw = [pts[1].clone().lerp(a, 0.6), a.clone().addScaledVector(d, 0.6), a.clone().addScaledVector(d, 1.1)];
        tube(bBark, tw, (t) => 0.035 - 0.025 * t, 5, { n: 4 }); addSupport(tw);
      }
    });
    // mossy roots spreading over the paving, diving back under it
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * TAU + tr() * 0.5, len = 0.7 + tr() * 0.8;
      const dx = Math.cos(a), dz = Math.sin(a);
      const pts = [];
      for (let i = 0; i <= 4; i++) {
        const t = i / 4, rr = 0.15 + len * t;
        pts.push(new THREE.Vector3(TREE.x + dx * rr + (tr() - 0.5) * 0.08, 0.32 * (1 - t) * (1 - t) + 0.05 * Math.sin(t * Math.PI) - 0.07 * t * t, TREE.z + dz * rr + (tr() - 0.5) * 0.08));
      }
      tube(bBark, pts, (t) => 0.09 * (1 - t) + 0.025, 7, { n: 12, colFn: (t, ny) => 0.65 + 0.35 * Math.max(0, ny) });
      // round 7 (the user: moss hard to see at 3 m): moss cushions sitting on the root's top, lumpy squashed spheres
      // (smooth normals, noise-displaced), 2-3 per root; the barkMoss shader covers them (sky-facing, near the ground)
      for (const t of [0.1, 0.24, 0.38, 0.52, 0.66].slice(0, 4 + (k % 2))) {
        const c = new THREE.CatmullRomCurve3(pts).getPoint(t), rad = 0.09 * (1 - t) + 0.025;
        const g = new THREE.SphereGeometry(1, 9, 6), P = g.attributes.position;
        for (let v = 0; v < P.count; v++) { const x = P.getX(v), y = P.getY(v), z = P.getZ(v), w = 1 + 0.3 * Math.sin(x * 7 + k + t * 5) * Math.sin(z * 6 + y * 5 + t * 9) + 0.12 * Math.sin(x * 17 + z * 13); P.setXYZ(v, x * w, y * w, z * w); }
        g.computeVertexNormals();
        const sx = rad * (0.75 + tr() * 0.45), sy = 0.03 + tr() * 0.03;
        appendGeometry(bBark, g, new THREE.Matrix4().makeRotationY(-a).premultiply(new THREE.Matrix4().makeTranslation(c.x, c.y + rad * 0.72, c.z)).multiply(new THREE.Matrix4().makeScale(sx * 1.3, sy, sx)));
        g.dispose();
      }
    }
    // and a ring of cushions where the trunk meets the paving
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * TAU + 0.4, g = new THREE.SphereGeometry(1, 9, 6);
      g.computeVertexNormals();
      appendGeometry(bBark, g, new THREE.Matrix4().makeTranslation(TREE.x + Math.cos(a) * 0.24, 0.1 + tr() * 0.06, TREE.z + Math.sin(a) * 0.24).multiply(new THREE.Matrix4().makeScale(0.07 + tr() * 0.04, 0.045, 0.06)));
      g.dispose();
    }
    colliders.push({ name: 'treeTrunk', box: new THREE.Box3(new THREE.Vector3(-8.4, 0, -1.6), new THREE.Vector3(-7.6, 3.6, -0.8)) });
    // Lantern wires (drawn thick enough to read at 10-15 m): long catenaries from the branches to the eaves, plus a
    // web of short wires between branch tips inside the canopy at two depths (front z > -0.6, back z < -1.8);
    // lanterns hang on the wires at different drops on drawn cords, as on the old-town street trees.
    const shopRail = shopInfo.balconyEaveRail;
    const hang = (pts, spacing, o = {}) => {
      const L = pts.reduce((acc, p, k) => acc + (k ? p.distanceTo(pts[k - 1]) : 0), 0), n = Math.max(1, Math.floor(L / spacing));
      const curve = new THREE.CatmullRomCurve3(pts);
      for (let k = 1; k < n; k++) {
        const p = curve.getPointAt(k / n), drop = o.drop ? o.drop[0] + tr() * (o.drop[1] - o.drop[0]) : 0;
        if (o.skip && o.skip(p)) continue;
        addLantern(p.clone().setY(p.y - Math.min(drop, Math.max(0, p.y - 3.0))), { group: o.group ?? 'wire', bias: o.bias, scale: o.scale ? o.scale() : undefined });
      }
    };
    const ends = [
      [tips[0], new THREE.Vector3(-2.55, shopRail.y + 0.04, shopRail.z)],
      [new THREE.Vector3(-7.95, 5.25, -1.82), new THREE.Vector3(1.35, shopRail.y + 0.04, shopRail.z)],
      [tips[1], new THREE.Vector3(-13.4, built.h1.roof.yAt(ZF + 0.5) - 0.18, ZF + 0.5)],
      [tips[7], new THREE.Vector3(-5.2, built.h3.roof.yAt(ZF + 0.45) - 0.12, ZF + 0.45)],
    ];
    ends.forEach(([a, b]) => {
      const pts = catenary(a, b, 0.07 * a.distanceTo(b), 16);
      tube(bCord, pts, () => 0.013, QL ? 5 : 4, { n: 24 });
      wires.push(pts); addSupport(pts);
      hang(pts, 0.78, { drop: [0, 0.12], bias: 'tree' });
      box(bCord, b.x, b.y, b.z, 0.04, 0.07, 0.04);
    });
    // round 3: three clear catenaries across the crown at three depths (front, middle, back), lanterns spaced
    // ~0.7 m on short drops in warm colours, instead of a dense web (it read as a decorated fir tree)
    const web = [[6, 3, 0.14], [1, 0, 0.12], [5, 7, 0.14]];
    for (const [ia, ib, sg] of web) {
      const pts = catenary(tips[ia], tips[ib], sg * tips[ia].distanceTo(tips[ib]), 12);
      tube(bCord, pts, () => 0.012, 4, { n: 14 });
      wires.push(pts); addSupport(pts);
      hang(pts, 0.7, { drop: [0.08, 0.3], group: 'tree', bias: 'tree', skip: (p) => p.y < 3.2 });
    }
  }

  // leaf texture (canvas) for canopy cards and the foreground cut-out
  function canvas(w, h) {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
  }
  function leafCluster(r) {
    const c = canvas(256, 256), g = c.getContext('2d');
    for (let i = 0; i < 46; i++) {
      const a = r() * TAU, d = 20 + r() * 90, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d * 0.8;
      g.save(); g.translate(x, y); g.rotate(a + (r() - 0.5));
      g.fillStyle = `hsl(${95 + r() * 30},${38 + r() * 18}%,${16 + r() * 16}%)`;
      g.beginPath(); g.ellipse(0, 0, 16 + r() * 10, 6 + r() * 3, 0, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(20,30,12,0.6)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-14, 0); g.lineTo(14, 0); g.stroke();
      g.restore();
    }
    return c;
  }
  let canopy = null, canopyLit = null;
  {
    const r = stream('canopy');
    const tex = new THREE.CanvasTexture(leafCluster(r)); tex.colorSpace = THREE.SRGBColorSpace; ownedTex.add(tex);
    const ext = M('leafCutout');
    const mat = (ext && (ext.map || ext.alphaMap)) ? ext : new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 });
    if (mat !== ext) ownedMats.add(mat);
    const n = QL ? 150 : 90, geo = new THREE.PlaneGeometry(1.3, 1.3);
    canopy = new THREE.InstancedMesh(geo, mat, n); canopy.name = 'town-canopy';
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
    const C = new THREE.Vector3(-8.1, 4.9, -1.0);
    let k = 0;
    while (k < n) {
      p.set((r() * 2 - 1) * 2.4, (r() * 2 - 1) * 1.2, (r() * 2 - 1) * 1.9);
      if (p.x * p.x / 5.76 + p.y * p.y / 1.44 + p.z * p.z / 3.61 > 1) continue;
      p.add(C); if (p.z < -2.85 || p.y < 3.7) continue;
      e.set(r() * TAU, r() * TAU, r() * TAU); q.setFromEuler(e); const sc = 0.8 + r() * 0.6; s.set(sc, sc, sc);
      canopy.setMatrixAt(k++, m.compose(p, q, s));
    }
    canopy.castShadow = true; canopy.receiveShadow = true;
    root.add(canopy);
    // round 4: lit leaf clusters. Leaf cards next to each lantern in or near the crown, unlit material tinted warm and
    // scaled by the distance to the lantern (instance colour), so the crown shows lantern-lit leaves and rims instead of
    // a black mass. One extra draw call.
    const inCrown = (v, k = 1) => { const dx = v.x - C.x, dy = v.y - C.y, dz = v.z - C.z; return dx * dx / 5.76 + dy * dy / 1.44 + dz * dz / 3.61 < k; };
    const near = lanternItems.filter((it) => (it.group === 'tree' || it.group === 'wire') && inCrown(it.pivot, 1.1));
    const nL = Math.min(near.length * 4, QL ? 60 : 40);
    if (nL > 0) {
      const litMat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, color: new THREE.Color(9.0, 3.0, 0.8) });   // lantern-lit leaves read olive-gold, not neon green
      litMat.name = 'town-canopy-lit'; ownedMats.add(litMat);
      const lit = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.75, 0.75), litMat, nL); lit.name = 'town-canopy-lit'; lit.userData.bakedLightFrom = 'lantern';
      const col = new THREE.Color(); lit.count = 0;
      for (let i = 0, tries = 0; i < nL && tries < nL * 20; tries++) {
        const it = near[i % near.length], ring = Math.floor(i / near.length);
        const a = r() * TAU, rr = 0.28 + ring * 0.12 + r() * 0.12;
        // above and behind the lantern (the cord side), never in front of it toward the quay camera
        p.set(it.pivot.x + Math.cos(a) * rr, it.pivot.y + 0.05 + r() * 0.35, it.pivot.z - 0.15 - Math.abs(Math.sin(a)) * rr);
        if (!inCrown(p, 1.0) || p.distanceTo(it.pivot) > 0.7) continue;   // round 5: lit by a lantern within 0.5 m of its body
        e.set(r() * TAU, r() * TAU, r() * TAU); q.setFromEuler(e); const sc = 0.6 + r() * 0.5; s.set(sc, sc, sc);
        lit.setMatrixAt(i, m.compose(p, q, s));
        const f = 1.15 - 0.22 * ring - 0.3 * r();
        lit.setColorAt(i, col.setRGB(f, f, f)); i++; lit.count = i;
      }
      lit.castShadow = false; lit.receiveShadow = false; lit.userData.noReflect = false;
      root.add(lit);
      canopyLit = lit;
    }
  }

  // ---------------------------------------------------------------- sampans
  // Hoi An rowing boats: long, low and narrow, a rockered keel so prow and stern rise in a curve out of the water,
  // painted strakes (shader band + a second painted strip + the light rail), big painted eyes on the bow, a small
  // lantern on a bow pole on two boats, a woven canopy on one. Moored at an angle to the quay so the quay camera sees
  // them three-quarter, not end-on; one lies out in the river near the quay camera.
  // Round 3: wider beam (1.5-1.6 m) and fuller sections, higher prow and stern, light plank interior, moored parallel
  // to the quay (yaw <= 11 deg), no bow-pole lanterns. Eyes are painted discs in vertex colour (red rim, white eye,
  // black pupil) on a self-lit material, so they read at night from the quay camera.
  const boats = [], ropes = [];
  // stone mooring bollards on the quay coping (round 4), one near each moored bow
  const BOLLARDS = [-8.4, -0.3, 5.9];
  for (const x of BOLLARDS) {
    lathe(bQuay, [[0, 0.1], [0.15, 0.1], [0.15, 0.16], [0.12, 0.22], [0.1, 0.34], [0.115, 0.42], [0.14, 0.47], [0.12, 0.52], [0, 0.53]], QL ? 12 : 9, { m: new THREE.Matrix4().makeTranslation(x, 0, -0.12) });
    colliders.push({ name: 'bollard', box: new THREE.Box3(new THREE.Vector3(x - 0.15, 0.1, -0.27), new THREE.Vector3(x + 0.15, 0.53, 0.03)) });
  }
  // round 7 (the user): the eyes are paint, lit like the hull (materials' boatEye, no emission); the vertex colours are
  // now albedo (white enamel 0.62 linear, red rim, black outline and pupil), not emitted light
  const eyeMat = () => M('boatEye', { vertex: true });
  {
    const br = stream('boats');
    const specs = [
      // round 4: every boat has its own length, body and stripe colour and sheer; the left two moved right/left so the
      // quay view's left frame edge no longer cuts a hull (A leaves the frame, B starts ~0.1 W in)
      { x: -11.9, z: 1.32, L: 6.2, yaw: 0.06, stripe: 0x2c5fa8, body: 0x6a3826, strip: 'fasciaRedGold', sheer: 1.0 },
      { x: -3.2, z: 2.3, L: 5.5, yaw: -0.1, stripe: 0x3d8a4a, body: 0x4a3326, strip: 'fasciaRedGold', canopy: true, sheer: 0.92 },
      { x: 2.75, z: 1.36, L: 6.0, yaw: 0.1, stripe: 0xb8352c, body: 0x7a5230, strip: 'shutterTeal', sheer: 1.06 },
      { x: 3.4, z: 4.6, L: 6.7, yaw: 0.18, stripe: 0x2a8a9a, body: 0x3c3632, strip: 'shutterGreen', pole: [7.05, 3.75], near: true, sheer: 1.12 },
    ];
    for (const sp of specs) {
      const grp = new THREE.Group(); grp.name = 'sampan';
      grp.position.set(sp.x, -1.1, sp.z); grp.rotation.y = sp.yaw; grp.updateMatrixWorld();
      const local = new Map();
      const LB = (name, opts) => { const k = name + JSON.stringify(opts || {}); if (!local.has(k)) local.set(k, { name, opts, p: [], n: [], uv: [], c: [], i: [], extra: {} }); return local.get(k); };
      const hull = LB('boatHull', { stripe: sp.stripe, body: sp.body, height: 0.55 }), wood = LB('plankWood', { tone: 0.8 }), eyeB = LB('boatEye'), stripB = LB(sp.strip);
      eyeB.extra.mat = eyeMat();
      const L = sp.L, Bm = 1.5 + br() * 0.1;
      const hb = (s) => (Bm / 2) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(s), 2.8)), 0.5);
      const shr = sp.sheer ?? 1, gh = (s) => 0.34 + (0.1 * s * s + 0.5 * Math.pow(Math.abs(s), 6) + (s > 0 ? 0.22 * Math.pow(s, 10) : 0)) * shr;
      const kd = (s) => -0.16 * Math.pow(Math.max(0, 1 - s * s), 0.4) + 0.27 * Math.pow(Math.abs(s), 4);
      const NS = QL ? 36 : 24, NP = QL ? 8 : 6;
      const hullPt = (s, f, inset) => {
        const a = (Math.abs(f) * Math.PI) / 2, w = hb(s) * (1 - inset), k = kd(s) + inset * 0.6;
        return [s * L / 2, k + (gh(s) - k) * (1 - Math.cos(a)), Math.sign(f) * w * Math.pow(Math.sin(a), 0.8)];
      };
      // point on the outer side at a given drop below the sheer
      const sidePt = (s, side, drop, off = 0) => {
        const k = kd(s), a = Math.acos(Math.min(1, drop / Math.max(1e-4, gh(s) - k)));
        return [s * L / 2, gh(s) - drop, side * (hb(s) + off) * Math.pow(Math.sin(a), 0.8)];
      };
      for (const [inset, out] of [[0, 1], [0.06, -1]]) {
        const d = gridData(NS, NP * 2, (i, j) => {
          const s = (i / NS) * 2 - 1, f = (j / NP) - 1, p = hullPt(s, f, inset);
          return [p[0], p[1], p[2], p[0], 0.55 - (gh(s) - p[1]) * 0.78, 1];
        });
        appendMesh(hull, d, {});
        const nArr = hull.n, base = hull.p.length / 3 - (NS + 1) * (NP * 2 + 1);
        const probe = base + (NS / 2) + (NS + 1) * (NP * 2);  // s = 0, f = +1 (starboard gunwale)
        if (nArr[probe * 3 + 2] * out < 0) {
          for (let k2 = hull.i.length - d.idx.length; k2 < hull.i.length; k2 += 3) { const t = hull.i[k2 + 1]; hull.i[k2 + 1] = hull.i[k2 + 2]; hull.i[k2 + 2] = t; }
          for (let k2 = base * 3; k2 < hull.n.length; k2++) hull.n[k2] = -hull.n[k2];
        }
      }
      // second painted strake under the shader band
      for (const side of [-1, 1]) {
        const d = gridData(NS - 4, 1, (i, j) => { const s = lerp(-0.9, 0.9, i / (NS - 4)), p = sidePt(s, side, j ? 0.22 : 0.3, 0.007); return [p[0], p[1], p[2], p[0], j ? 0.08 : 0, 1]; });
        appendMesh(stripB, d, { facing: [0, 0, side] });
      }
      // gunwale rail joining the shells
      for (const f of [-1, 1]) {
        const pts = []; for (let i = 0; i <= NS; i++) { const s = (i / NS) * 2 - 1; const p = hullPt(s * 0.985, f, 0.03); pts.push(new THREE.Vector3(p[0], p[1] + 0.012, p[2])); }
        tube(wood, pts, () => 0.034, 5, { n: NS });
      }
      // floor boards, thwarts, an oar lying across
      const fy = kd(0) + 0.14;
      const fl = gridData(10, 1, (i, j) => { const s = lerp(-0.7, 0.7, i / 10), w = hb(s) * 0.72 * (j ? 1 : -1); return [s * L / 2, fy + 0.08 * Math.pow(Math.abs(s), 4), w, s * L / 2, w, 1]; });
      appendMesh(wood, fl, { facing: [0, 1, 0] });
      for (const s of [-0.5, 0.05, 0.55]) box(wood, s * L / 2, gh(s) - 0.07, 0, 0.18, 0.04, hb(s) * 1.9);
      const om = new THREE.Matrix4().makeRotationY(0.22 + br() * 0.2).setPosition(0.1, gh(0) - 0.02, 0);
      box(wood, 0, 0, 0, 2.6, 0.035, 0.05, { m: om });
      box(wood, 1.32, 0, 0, 0.36, 0.02, 0.13, { m: om });
      // big painted eyes on both sides of the bow (+x end)
      const sE = 0.78;
      for (const f of [-1, 1]) {
        const c = sidePt(sE, f, 0.15, 0.012), c2 = sidePt(sE + 0.02, f, 0.15, 0.012), c3 = sidePt(sE, f, 0.12, 0.012);
        const T = new THREE.Vector3(c2[0] - c[0], c2[1] - c[1], c2[2] - c[2]).normalize();
        const U = new THREE.Vector3(c3[0] - c[0], c3[1] - c[1], c3[2] - c[2]).normalize();
        const Nn = new THREE.Vector3().crossVectors(T, U).normalize(); if (Nn.z * f < 0) Nn.negate();
        const NE = 18, ctr0 = new THREE.Vector3(...c);
        // round 4: smaller (0.32 m long) with a dark outline: black outline, thin red rim, white almond, black pupil
        // toward the bow; each layer 3 mm further out
        for (const [ex, ey, dx, lift, rgb, round] of [[0.165, 0.088, 0, 0.003, [0.012, 0.01, 0.01], 0], [0.145, 0.074, 0, 0.006, [0.42, 0.05, 0.04], 0], [0.122, 0.057, 0, 0.009, [0.62, 0.6, 0.55], 0], [0.042, 0.042, 0.035, 0.012, [0.01, 0.01, 0.012], 1]]) {
          const pos = [], uv = [], idx = [];
          const ctr = ctr0.clone().addScaledVector(T, dx).addScaledVector(Nn, lift);
          pos.push(ctr.x, ctr.y, ctr.z); uv.push(0.5, 0.5);
          for (let k2 = 0; k2 <= NE; k2++) {
            const a = (k2 / NE) * TAU, ca = Math.cos(a), sa = Math.sin(a);
            const yy = round ? sa * ey : sa * ey * (1 - 0.35 * Math.abs(ca)) * (sa > 0 ? 1 : 0.8);
            const p = ctr.clone().addScaledVector(T, ca * ex).addScaledVector(U, yy);
            pos.push(p.x, p.y, p.z); uv.push(0.5 + ca * 0.5, 0.5 + yy / ey * 0.5);
          }
          for (let k2 = 1; k2 <= NE; k2++) idx.push(0, k2, k2 + 1);
          appendMesh(eyeB, { pos, uv, idx }, { facing: [Nn.x, Nn.y, Nn.z], rgb });
        }
      }
      // woven canopy (two shells so it reads from inside and outside)
      if (sp.canopy) {
        const can = wood;
        for (const [rs, dir] of [[1, 1], [0.96, -1]]) {
          const d = gridData(8, 10, (i, j) => { const s = lerp(-0.3, 0.16, i / 8), th = dir > 0 ? (j / 10) * Math.PI : (1 - j / 10) * Math.PI, R = hb(s) * 0.96 * rs;
            return [s * L / 2, gh(s) - 0.03 + R * Math.sin(th) * 0.8, R * Math.cos(th), s * L / 2, th * R, 1]; });
          appendMesh(can, d, {});
        }
      }
      // small lantern on a bow pole
      let poleTip = null;
      if (sp.lantern) {
        const sx = 0.86 * L / 2, y0 = gh(0.86) - 0.06;
        const pp = [new THREE.Vector3(sx, y0, 0), new THREE.Vector3(sx + 0.03, y0 + 0.6, 0), new THREE.Vector3(sx + 0.12, y0 + 0.92, 0), new THREE.Vector3(sx + 0.32, y0 + 0.98, 0)];
        tube(wood, pp, () => 0.02, 5, { n: 10 });
        const wp = pp.map((p) => p.clone().applyMatrix4(grp.matrixWorld));
        addSupport(wp); poleTip = wp[wp.length - 1];
        addLantern(poleTip.clone().add(new THREE.Vector3(0, -0.03, 0)), { group: 'boat', shape: 'round', color: lrng() < 0.6 ? 'red' : 'orange', scale: 0.6, swayGain: 0.5 });
      }
      for (const e of local.values()) { const mesh = finalize(e); if (mesh) grp.add(mesh); }
      root.add(grp);
      // gunwale outline in world space (for the quay / steps / pole overlap check)
      const outline = [];
      for (let i = 0; i <= 24; i++) for (const f of [-1, 1]) { const sv = (i / 24) * 2 - 1, p = hullPt(sv, f, 0); outline.push(new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(grp.matrixWorld)); }
      // waterline footprint (local water level y = 0): where the keel line meets the water, and the shell's half-width
      // at that level amidships. water.js cuts exactly this out of the river, so no water shows inside the hull and no
      // hole opens beside it.
      let sW = 1; for (let s = 0; s <= 1; s += 0.005) { if (kd(s) >= 0) { sW = s; break; } }
      const k0 = kd(0), a0 = Math.acos(Math.max(-1, Math.min(1, 1 - (0 - k0) / (gh(0) - k0))));
      const waterline = { halfLen: sW * L / 2, halfBeam: hb(0) * Math.pow(Math.sin(a0), 0.8) };
      boats.push({ group: grp, x: sp.x, z: sp.z, length: L, beam: Bm, phase: br() * TAU, baseYaw: sp.yaw, near: !!sp.near, outline, waterline });
      const cy = Math.cos(sp.yaw), sy = Math.abs(Math.sin(sp.yaw)), ax = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), sp.yaw);
      for (const f of [-1 / 3, 0, 1 / 3]) {   // three boxes along the hull axis, so a yawed hull is not one loose box
        const c = new THREE.Vector3(sp.x, -0.75, sp.z).addScaledVector(ax, f * L), l = L / 3, bw = Bm * (f ? 0.75 : 1);
        colliders.push({ name: 'boat' + boats.length, box: new THREE.Box3().setFromCenterAndSize(c, new THREE.Vector3(l * cy + bw * sy, 1.0, l * sy + bw * cy)) });
      }
      // mooring rope from the bow to the quay ring, or to a bamboo pole for the boat out in the river
      const bow = new THREE.Vector3(L / 2 * 0.96, gh(0.96) - 0.05, 0).applyMatrix4(grp.matrixWorld);
      let ringP;
      if (sp.pole) {
        cyl(bPlankL, new THREE.Vector3(sp.pole[0], -2.0, sp.pole[1]), new THREE.Vector3(sp.pole[0] + 0.05, 1.4, sp.pole[1] - 0.03), 0.045, 0.032, 6);
        ringP = new THREE.Vector3(sp.pole[0] + 0.02, -0.35, sp.pole[1]);
      } else {
        // round 4: tie to the nearest stone bollard on the coping (neck at y 0.36)
        const bx = BOLLARDS.reduce((a, b) => (Math.abs(b - bow.x) < Math.abs(a - bow.x) ? b : a));
        ringP = new THREE.Vector3(bx, 0.36, -0.12);
      }
      // round 4: hemp-coloured rope, 2.2 cm, in a sagging curve, with a loop round the bollard neck or pole
      const mid = bow.clone().lerp(ringP, 0.5); mid.y -= 0.18 + 0.04 * bow.distanceTo(ringP);
      tube(bPaper, [bow, bow.clone().lerp(mid, 0.5).add(new THREE.Vector3(0, -0.05, 0)), mid, mid.clone().lerp(ringP, 0.6), ringP], () => 0.022, 5, { n: 18 });
      const loopR = sp.pole ? 0.07 : 0.11, lp = [];
      for (let k2 = 0; k2 <= 10; k2++) { const a = (k2 / 10) * TAU; lp.push(new THREE.Vector3(ringP.x + Math.cos(a) * loopR, ringP.y + 0.012 * Math.sin(a * 2), ringP.z + Math.sin(a) * loopR)); }
      tube(bPaper, lp, () => 0.02, 4, { n: 20 });
      ropes.push({ boat: boats.length - 1, from: bow.clone(), to: ringP.clone(), tieDist: sp.pole ? Math.hypot(ringP.x - sp.pole[0], ringP.z - sp.pole[1]) : Math.min(...BOLLARDS.map((x) => Math.hypot(ringP.x - x, ringP.z + 0.12))) });
    }
    // bamboo mooring poles in the river
    const poles = [[-9.25, 3.6], [-3.2, 4.0], [4.9, 3.0]];
    for (const [x, z] of poles) cyl(bPlankL, new THREE.Vector3(x, -2.0, z), new THREE.Vector3(x + 0.05, 1.3, z - 0.03), 0.04, 0.03, 6);
    // a boat overlaps when its gunwale reaches the quay wall face (z 0.05 + 8 cm), the steps' footprint, or a pole
    // other than its own mooring pole stands inside its outline (within 12 cm)
    for (const b of boats) {
      let hit = false;
      for (const p of b.outline) {
        if (p.z < 0.13) hit = true;
        if (p.x > stepX0 - 0.35 && p.x < stepX1 + 0.05 && p.z < stepZ + 0.15) hit = true;
      }
      for (const [x, z] of poles) {
        const lx = (x - b.x) * Math.cos(b.baseYaw) - (z - b.z) * Math.sin(b.baseYaw), lz = (x - b.x) * Math.sin(b.baseYaw) + (z - b.z) * Math.cos(b.baseYaw);
        if (Math.abs(lx) < b.length / 2 + 0.12 && Math.abs(lz) < b.beam / 2 + 0.12) hit = true;
      }
      b.quayOverlap = hit;
    }
  }

  // ---------------------------------------------------------------- lanterns (instanced, per shape and colour)
  const lanternMeshes = [];
  const SHAPES = {
    round: { cord: 0.24, prof: (seg) => { const p = []; for (let k = 0; k <= 10; k++) { const a = -Math.PI / 2 + (k / 10) * Math.PI; p.push([Math.max(0.045, 0.2 * Math.cos(a)), 0.19 * Math.sin(a)]); } return p; }, half: 0.19 },
    long: { cord: 0.2, prof: () => { const p = []; for (let k = 0; k <= 12; k++) { const t = k / 12; p.push([Math.max(0.04, 0.135 * Math.pow(Math.sin(Math.PI * t), 0.75) * (1 - 0.15 * t)), -0.25 + 0.5 * t]); } return p; }, half: 0.25 },
  };
  const lanternGeo = {};
  for (const [name, S] of Object.entries(SHAPES)) {
    const seg = QL ? 28 : 18, ribs = 12;
    const body = { p: [], n: [], uv: [], c: [], i: [] }, frame = { p: [], n: [], uv: [], c: [], i: [] };
    const yc = -(S.cord + 0.03 + S.half);           // body centre below the pivot
    const prof = S.prof().map(([r, y]) => [r, y + yc]);
    lathe(body, prof, seg, { rFn: (a) => 0.955 + 0.045 * Math.abs(Math.sin((ribs * a) / 2)) });
    // tassel on the dark frame mesh (round 4: on the silk body it glowed as a pale spike under white lanterns)
    lathe(frame, [[0.0, yc - S.half - 0.17], [0.026, yc - S.half - 0.17], [0.014, yc - S.half - 0.04], [0.0, yc - S.half - 0.03]], 8);
    lathe(frame, [[0.0, yc + S.half - 0.005], [0.055, yc + S.half - 0.005], [0.055, yc + S.half + 0.03], [0.0, yc + S.half + 0.03]], 10);
    lathe(frame, [[0.0, yc - S.half - 0.025], [0.05, yc - S.half - 0.025], [0.05, yc - S.half + 0.005], [0.0, yc - S.half + 0.005]], 10);
    cyl(frame, new THREE.Vector3(0, yc + S.half + 0.03, 0), new THREE.Vector3(0, 0, 0), 0.007, 0.007, 4);
    lanternGeo[name] = { body: toGeometry(body), frame: toGeometry(frame), length: -yc, height: 2 * S.half + 0.055 };
  }
  function toGeometry(e) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(e.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(e.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(e.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(e.c, 3));
    g.setIndex(e.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(e.i, 1) : new THREE.Uint16BufferAttribute(e.i, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
  // Round 4: no two lanterns may intersect in 3D, nor overlap on screen from the Window view camera (the critic saw
  // a pink lantern cut into a yellow one behind it). Each lantern is an ellipsoid (silk radius x half height, scaled)
  // at its hanging centre. Interior stock lanterns slide along their ceiling beam (x) to clear; others are dropped.
  const lanternOverlap = { pairs3D: 0, pairsWindow: 0, moved: 0, dropped: 0 };
  {
    const ell = (it) => { const S = SHAPES[it.shape], r = (it.shape === 'round' ? 0.2 : 0.135) * it.scale, hh = S.half * it.scale;
      const c = it.pivot.clone(); c.y -= (S.cord + 0.03 + S.half) * it.scale; return { c, r, hh }; };
    const hit3 = (a, b) => { const A = ell(a), Bq = ell(b); const dx = Math.hypot(A.c.x - Bq.c.x, A.c.z - Bq.c.z) / (A.r + Bq.r), dy = (A.c.y - Bq.c.y) / (A.hh + Bq.hh); return dx * dx + dy * dy < 1; };
    const wb = shopInfo && shopInfo.window, wc = wb && wb.getCenter ? wb.getCenter(new THREE.Vector3()) : new THREE.Vector3(-1.6, 1.8, -4);
    const camW = new THREE.Vector3(wc.x, wc.y + 1.2 * Math.sin(6 * DEG), (wb && wb.max ? wb.max.z : -3.9) + 0.45 + 1.2 * Math.cos(6 * DEG));
    const scr = (it) => { const E = ell(it), d = camW.z - E.c.z; if (d < 0.3 || d > 9) return null; const sx = (E.c.x - camW.x) / d, sy = (E.c.y - camW.y) / d; if (Math.abs(sx) > 0.8 || Math.abs(sy) > 0.46) return null; return { x: (E.c.x - camW.x) / d, y: (E.c.y - camW.y) / d, rx: E.r * 1.08 / d, ry: (E.hh + 0.04) / d, d }; };
    const hitW = (a, b) => { const A = scr(a), Bq = scr(b); if (!A || !Bq) return false; const dx = (A.x - Bq.x) / (A.rx + Bq.rx), dy = (A.y - Bq.y) / (A.ry + Bq.ry); return dx * dx + dy * dy < 1; };
    const pairHit = (a, b) => hit3(a, b) || ((a.group === 'interior' || b.group === 'interior') && hitW(a, b));
    const clashWith = (i) => { for (let j = 0; j < lanternItems.length; j++) if (j !== i && pairHit(lanternItems[i], lanternItems[j])) return j; return -1; };
    const clash = (i) => clashWith(i) >= 0;
    const room = shopInfo && shopInfo.interior && shopInfo.interior.room, ix0 = room ? room.min.x : -2.77, ix1 = room ? room.max.x : 1.77;
    for (let i = 0; i < lanternItems.length; i++) {
      const it = lanternItems[i];
      const j = clashWith(i);
      if (j < 0) continue;
      // a warm lantern keeps its place when the other one is cold and movable (that one is handled at its turn)
      if (WARM.has(it.color) && !WARM.has(lanternItems[j].color) && j > i) continue;
      let ok = false;
      // touching neighbours on one string: shrink the silk a little first (down to 80 %)
      const sc0 = it.scale;
      for (const f of [0.92, 0.85, 0.8]) { it.scale = sc0 * f; if (!clash(i)) { ok = true; lanternOverlap.shrunk = (lanternOverlap.shrunk || 0) + 1; break; } }
      if (!ok) it.scale = sc0;
      if (!ok && it.group === 'interior') {
        const x0 = it.pivot.x;
        for (const dx of [0.14, -0.14, 0.28, -0.28, 0.42, -0.42, 0.56, -0.56, 0.7, -0.7, 0.84, -0.84]) {
          it.pivot.x = x0 + dx; if (it.pivot.x < Math.min(ix0, ix1) + 0.3 || it.pivot.x > Math.max(ix0, ix1) - 0.3) continue;
          if (!clash(i)) { ok = true; lanternOverlap.moved++; break; }
        }
        if (!ok) it.pivot.x = x0;
      }
      if (!ok) { lanternOverlap.dropped++; lanternItems.splice(i, 1); i--; }
    }
    for (let i = 0; i < lanternItems.length; i++) for (let j = i + 1; j < lanternItems.length; j++) {
      if (hit3(lanternItems[i], lanternItems[j])) lanternOverlap.pairs3D++;
      if ((lanternItems[i].group === 'interior' || lanternItems[j].group === 'interior') && hitW(lanternItems[i], lanternItems[j])) lanternOverlap.pairsWindow++;
    }
  }
  // cords from the nearest drawn support to every lantern's pivot; attachment and size numbers for check()
  const lanternStats = { unattached: 0, gapMax: 0, cords: 0, heightMax: 0, heightMin: Infinity, cold: 0 };
  {
    const q = new THREE.Vector3();
    for (const it of lanternItems) {
      const d = supports.length ? nearestSupport(it.pivot, q) : Infinity;
      it.supportGap = d;
      if (d > 1.5) { lanternStats.unattached++; (lanternStats.unattachedGroups ||= []).push(it.group); continue; }
      lanternStats.gapMax = Math.max(lanternStats.gapMax, d);
      if (d > 0.03) { tube(bCord, [q.clone(), q.clone().lerp(it.pivot, 0.5), it.pivot.clone()], () => 0.006, 3, { n: 2 }); lanternStats.cords++; }
    }
  }
  const groupsBy = new Map();
  lanternItems.forEach((it, idx) => {
    const k = it.shape + '|' + it.color;
    if (!groupsBy.has(k)) groupsBy.set(k, []);
    groupsBy.get(k).push(idx);
  });
  const frameBy = { round: [], long: [] };
  lanternItems.forEach((it, idx) => frameBy[it.shape].push(idx));
  for (const [k, list] of groupsBy) {
    const [shape, color] = k.split('|');
    const im = new THREE.InstancedMesh(lanternGeo[shape].body, M('silkLantern', { color: LCOL[color] }), list.length);
    im.name = 'lanterns-' + k; im.castShadow = false; im.receiveShadow = false;
    list.forEach((li, j) => { lanternItems[li].body = { mesh: im, index: j }; });
    lanternMeshes.push(im); root.add(im);
  }
  for (const shape of ['round', 'long']) {
    const list = frameBy[shape]; if (!list.length) continue;
    const im = new THREE.InstancedMesh(lanternGeo[shape].frame, M('lanternFrame'), list.length);
    im.name = 'lantern-frames-' + shape; im.castShadow = false;
    list.forEach((li, j) => { lanternItems[li].frame = { mesh: im, index: j }; });
    lanternMeshes.push(im); root.add(im);
  }
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qy = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _yAxis = new THREE.Vector3(0, 1, 0);
  const dirty = new Set();
  function setSwing(i, ax, az) {
    const it = lanternItems[i]; if (!it) return;
    _e.set(ax, 0, az); _q.setFromEuler(_e); _qy.setFromAxisAngle(_yAxis, it.yaw); _q.multiply(_qy);
    _s.setScalar(it.scale); _m.compose(it.pivot, _q, _s);
    it.body.mesh.setMatrixAt(it.body.index, _m); it.frame.mesh.setMatrixAt(it.frame.index, _m);
    dirty.add(it.body.mesh); dirty.add(it.frame.mesh);
    it.swing = [ax, az];
  }
  function commitLanterns() { for (const m of dirty) { m.instanceMatrix.needsUpdate = true; } dirty.clear(); }
  // One empty Object3D per lantern at its hanging point (cloth.js drives rotation.x / rotation.z of these); town copies
  // the pivot rotations into the instance matrices every frame.
  const swayPivots = [];
  lanternItems.forEach((it, i) => {
    it.length = lanternGeo[it.shape].length * it.scale; it.center = it.pivot.clone().add(new THREE.Vector3(0, -it.length, 0));
    const o = new THREE.Object3D(); o.name = 'lantern-pivot-' + i; o.position.copy(it.pivot); o.userData.lantern = i; o.userData.length = it.length;
    root.add(o); swayPivots.push(o); it.pivotObject = o;
    setSwing(i, 0, 0);
    const hgt = lanternGeo[it.shape].height * it.scale;   // silk body with its caps, tassel excluded
    lanternStats.heightMax = Math.max(lanternStats.heightMax, hgt); lanternStats.heightMin = Math.min(lanternStats.heightMin, hgt);
    if (!WARM.has(it.color)) lanternStats.cold++;
  });
  commitLanterns();
  for (const m of lanternMeshes) m.computeBoundingSphere();

  // ---------------------------------------------------------------- foreground cut-out (bougainvillea at the frame corner)
  const cut = new THREE.Group(); cut.name = 'town-foreground'; scene.add(cut);
  const cutLayers = [];
  {
    const r = stream('cutout');
    const W = 1024, H = 640, c = canvas(W, H), g = c.getContext('2d');
    // branches enter from the top-right corner; nothing is painted near the left and bottom borders
    const stems = [];
    for (let k = 0; k < 4; k++) {
      const p0 = [W * (0.75 + r() * 0.3), -10], p1 = [W * (0.5 + r() * 0.3), H * (0.2 + r() * 0.25)], p2 = [W * (0.18 + r() * 0.35), H * (0.45 + r() * 0.3)];
      stems.push([p0, p1, p2]);
      g.strokeStyle = '#2e2418'; g.lineCap = 'round';
      for (let s = 0; s < 3; s++) { g.lineWidth = 9 - s * 3; g.beginPath(); g.moveTo(...p0); g.quadraticCurveTo(...p1, ...p2.map((v, i) => (i ? v : v + s * 40))); g.stroke(); }
    }
    const qpt = (st, t) => { const [a, b, cc] = st, u = 1 - t; return [u * u * a[0] + 2 * u * t * b[0] + t * t * cc[0], u * u * a[1] + 2 * u * t * b[1] + t * t * cc[1]]; };
    for (let i = 0; i < 520; i++) {
      const st = stems[Math.floor(r() * stems.length)], t = Math.pow(r(), 0.8), [x, y] = qpt(st, t);
      const ox = x + (r() - 0.5) * 70, oy = y + (r() - 0.5) * 60;
      if (ox < 40 || oy > H - 40) continue;
      g.save(); g.translate(ox, oy); g.rotate(r() * TAU);
      const bract = r() < 0.4 && t > 0.25;
      if (bract) {
        g.fillStyle = `hsl(${318 + r() * 18},${66 + r() * 20}%,${44 + r() * 16}%)`;   // round 6: lighter so it reads at night
        for (let k = 0; k < 3; k++) { g.rotate(TAU / 3); g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(10, -6, 14, -16, 0, -20); g.bezierCurveTo(-14, -16, -10, -6, 0, 0); g.fill(); }
        g.fillStyle = '#f2e6b0'; g.beginPath(); g.arc(0, 0, 2, 0, TAU); g.fill();
      } else {
        g.fillStyle = `hsl(${100 + r() * 30},${35 + r() * 20}%,${20 + r() * 14}%)`;
        g.beginPath(); g.ellipse(0, 0, 18 + r() * 10, 9 + r() * 4, 0, 0, TAU); g.fill();
      }
      g.restore();
    }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.premultiplyAlpha = true; tex.anisotropy = 4; ownedTex.add(tex);
    const mkMat = (tint) => { const m = new THREE.MeshStandardMaterial({ map: tex, color: tint, transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.85 }); ownedMats.add(m); return m; };
    // round 6 (manual): bougainvillea fixed in the world, spilling over both ends of the lantern shop's balcony rail
    // onto its pentroof, where the balcony lanterns light it. It used to be parented to the camera, which glued it to
    // the screen corners: a branch must stay where it grows and leave the frame when the camera turns away.
    const railTop = 3.34 + 0.95, railZ = -4 + 0.12 + 0.06;
    for (const [x, w, hgt, yaw, tint] of [[1.25, 1.7, 1.0, -0.12, 0xffffff], [-2.3, 1.3, 0.85, 0.1, 0xf0e8e0]]) {
      const geo = new THREE.PlaneGeometry(w, hgt);
      geo.translate(0, -hgt / 2, 0);                      // pivot on the top edge, where the stems leave the wall
      const mesh = new THREE.Mesh(geo, mkMat(tint)); mesh.renderOrder = 20; mesh.raycast = () => {};
      mesh.position.set(x, railTop, railZ); mesh.rotation.y = yaw;
      mesh.userData.noCollide = true; mesh.userData.noReflect = true; mesh.userData.noHeight = true; mesh.userData.noClay = true; cut.add(mesh);
      cutLayers.push({ mesh, phase: r() * TAU, yaw });
    }
  }

  // ---------------------------------------------------------------- finalize buckets into meshes
  function finalize(e) {
    if (!e.i.length) return null;
    const g = toGeometry(e);
    const mat = e.extra.mat || M(e.name, e.opts);
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = 'town-' + e.name + (e.opts ? JSON.stringify(e.opts) : '');
    mesh.castShadow = e.extra.cast !== false; mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    if (e.extra.noReflect) mesh.userData.noReflect = true;
    return mesh;
  }
  const staticMeshes = [];
  for (const e of buckets.values()) { const m = finalize(e); if (m) { root.add(m); staticMeshes.push(m); } }
  for (const b of boats) for (const m of b.group.children) m.matrixAutoUpdate = true;

  // ---------------------------------------------------------------- overlap check of the main placed objects
  let overlaps = 0; const overlapList = [];
  for (let i = 0; i < colliders.length; i++) for (let j = i + 1; j < colliders.length; j++) {
    const a = colliders[i], b = colliders[j];
    if (/^(h\d|shop|f\d+)$/.test(a.name) && /^(h\d|shop|f\d+)$/.test(b.name)) continue;  // row houses share party walls
    if (a.name === b.name) continue;                                                       // pieces of one object
    const I = a.box.clone().intersect(b.box);
    if (!I.isEmpty()) { const s = I.getSize(new THREE.Vector3()); if (Math.min(s.x, s.y, s.z) > 0.02) { overlaps++; overlapList.push(a.name + '/' + b.name); } }
  }
  if (overlaps) console.warn('[town] overlapping objects:', overlapList.join(', '));
  // round 5: lightsWithoutFixture. Every self-lit piece (town-glow: window glow, vents, lit rooms and their goods, far
  // bank windows) must lie within 0.5 m of a fixture: a window or vent on a wall (facade records), a house or the gate
  // (lit rooms behind their openings), or the far-bank silhouettes. Lit leaf cards must sit within 0.7 m of a lantern
  // pivot (0.5 m of its body). Lanterns are their own fixtures (lanternsUnattached covers their supports).
  const fixtureCheck = (() => {
    const fx = [];
    for (const r of facadeRecs) fx.push(new THREE.Box3(new THREE.Vector3(r.x0, r.y0, r.zF - 0.3), new THREE.Vector3(r.x1, r.y1, r.zF + 0.1)));
    for (const c of colliders) if (/^(h\d|shop|f\d+|gate)$/.test(c.name)) fx.push(c.box);
    const far = new THREE.Box3(new THREE.Vector3(-200, -3, 30), new THREE.Vector3(200, 60, 200));
    let bad = 0; const list = [], cc = new THREE.Vector3();
    for (const g of glowChunks) {
      g.getCenter(cc);
      if (far.containsPoint(cc)) continue;
      if (fx.some((b) => b.distanceToPoint(cc) <= 0.5)) continue;
      bad++; list.push(cc.toArray().map((v) => v.toFixed(2)).join(','));
    }
    let cardsFar = 0;
    if (canopyLit) {
      const mm = new THREE.Matrix4(), pp = new THREE.Vector3();
      for (let i = 0; i < canopyLit.count; i++) {
        canopyLit.getMatrixAt(i, mm); pp.setFromMatrixPosition(mm);
        let best = Infinity; for (const it of lanternItems) best = Math.min(best, pp.distanceTo(it.pivot));
        if (best > 0.7) cardsFar++;
      }
    }
    return { bad: bad + cardsFar, list, cardsFar };
  })();

  // ---------------------------------------------------------------- layout for the other modules
  const lanternState = lanternItems.map(() => ({ ax: 0, az: 0, vx: 0, vz: 0 }));
  Object.assign(layout, {
    lanternShop: { front: shopInfo.front, window: shopInfo.window, door: shopInfo.door, x0: -3, x1: 2, frameFaceZ: shopInfo.frameFaceZ, balconyEaveRail: shopInfo.balconyEaveRail, pentroofRail: shopInfo.pentroofRail },
    interior: shopInfo.interior,
    eaves: eavePts, eaveLines,
    tree: TREE.clone(), treeCanopy: { center: new THREE.Vector3(-8.1, 4.9, -1.0), radius: new THREE.Vector3(2.4, 1.2, 1.9) },
    wires,
    bannerAnchor: (() => { const p = new THREE.Vector3(-2.66, shopInfo.pentroofRail.y - 0.04, shopInfo.pentroofRail.z + 0.08); return { pos: p, top: p, position: p, width: 0.46, height: 1.45, normal: new THREE.Vector3(0, 0, 1) }; })(),
    flapAnchors,
    quayEdge: 0, waterY: -1.1, quayTop: 0,
    steps: { x0: stepX0, x1: stepX1, z0: 0.05, z1: stepZ + 0.05, n: nSteps },
    farBank: { signPos: signPos.clone(), z: 34, wallZ: 31 },
    gate: { center: new THREE.Vector3(11, 0, -6.8), front: -5, eaveY: G.yE, ridgeY: G.yE + G.H },
    boats: boats.map((b) => ({ group: b.group, x: b.x, z: b.z, length: b.length, beam: b.beam, yaw: b.baseYaw, near: b.near, waterline: b.waterline })),
    colliders,
    lightHints,
    swayLanterns: swayPivots,
    windows: lightHints.filter((h) => h.kind === 'window' && h.open).map((h) => h.box),
    lanterns: Object.assign(lanternItems.map((it) => ({ object3D: it.pivotObject, mesh: it.body.mesh, index: it.body.index, frame: it.frame, pivot: it.pivot, length: it.length, color: it.color, shape: it.shape, group: it.group })), {
      items: lanternItems, pivots: swayPivots, meshes: lanternMeshes, count: lanternItems.length,
      setSwing, commit: commitLanterns,
      // 'cloth' when another module moves the pivots (detected from their rotations, or set by that module);
      // 'town' when town.js runs its own springs because nobody else does after a short grace period.
      driver: null,
    }),
  });

  // ---------------------------------------------------------------- per-frame
  const wind = (t, ph) => (Math.sin(1.3 * t + ph) + 0.5 * Math.sin(2.9 * t + ph * 1.7)) * (0.6 + 0.4 * Math.sin(0.21 * t + 0.3));
  const tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
  let simT = 0, frames = 0;
  const api = {
    update(dt, t) {
      const reduced = !!ctx.reduced, amp = reduced ? 0.3 : 1;
      // lantern sway: cloth.js (or any module) rotates layout.swayLanterns; if nobody does within ~0.6 s, town runs
      // its own pendulums (fixed 1/240 s substeps, so 60 and 120 Hz agree).
      frames++;
      if (!layout.lanterns.driver) {
        for (let i = 0; i < swayPivots.length; i++) { const o = swayPivots[i]; if (o.rotation.x !== 0 || o.rotation.z !== 0) { layout.lanterns.driver = 'cloth'; break; } }
        if (!layout.lanterns.driver && frames > 36) layout.lanterns.driver = 'town';
      }
      if (layout.lanterns.driver === 'town') {
        const h = 1 / 240; let rem = Math.min(dt, 0.05);
        while (rem > 1e-9) {
          const st = Math.min(h, rem); rem -= st; simT += st;
          for (let i = 0; i < lanternItems.length; i++) {
            const it = lanternItems[i], s = lanternState[i];
            const w2 = 9.81 / Math.max(0.2, it.length), ph = it.pivot.x * 0.7 + it.pivot.z * 0.31;
            const f = 0.9 * amp * it.swayGain;
            s.vx += (-w2 * s.ax - 1.6 * s.vx + f * wind(simT, ph) * 0.6) * st;
            s.vz += (-w2 * s.az - 1.6 * s.vz + f * wind(simT * 0.9, ph + 2.1)) * st;
            s.ax += s.vx * st; s.az += s.vz * st;
          }
        }
        for (let i = 0; i < lanternItems.length; i++) { swayPivots[i].rotation.x = lanternState[i].ax; swayPivots[i].rotation.z = lanternState[i].az; }
      }
      for (let i = 0; i < swayPivots.length; i++) { const r = swayPivots[i].rotation; setSwing(i, r.x, r.z); }
      commitLanterns();
      // boats bob and roll a little
      for (const b of boats) {
        b.group.position.y = -1.1 + 0.018 * amp * Math.sin(t * 0.9 + b.phase);
        b.group.rotation.x = 0.012 * amp * Math.sin(t * 0.7 + b.phase * 1.3);
        b.group.rotation.y = b.baseYaw + 0.01 * amp * Math.sin(t * 0.23 + b.phase);
      }
      // bougainvillea: fixed in the world, it only sways a little about its top edge in the wind
      for (const L of cutLayers) {
        L.mesh.rotation.x = 0.035 * amp * Math.sin(t * 0.8 + L.phase) + 0.012 * amp * Math.sin(t * 2.1 + L.phase * 2);
        L.mesh.rotation.z = 0.02 * amp * Math.sin(t * 0.6 + L.phase * 1.7);
      }
    },
    check() {
      let calls = 0, tris = 0;
      const fc = facadeCheck();
      root.traverse((o) => {
        if (!o.isMesh || !o.visible) return;
        calls++;
        const g = o.geometry, n = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
        tris += n * (o.isInstancedMesh ? o.count : 1);
      });
      // round 7 (the user): selfLitDecals = meshes that are not light sources (lanterns, windows/glow, signs, lamps,
      // screens) yet use an unlit material or emit more than 0.05 (linear, emissive colour x intensity). Leaf cards lit
      // by a lantern within 0.7 m are baked lantern light, listed apart (bakedLit) so the number stays honest.
      const SRC = /glow|silk|lantern(?!Frame)|window|screen|sign|plaque|lamp|neon|crt/i;
      const selfLit = [], bakedLit = [];
      root.traverse((o) => {
        if (!o.isMesh || !o.visible) return;
        for (const mt of [].concat(o.material)) {
          const em = mt.emissive ? Math.max(mt.emissive.r, mt.emissive.g, mt.emissive.b) * (mt.emissiveIntensity ?? 1) : 0;
          if (!(mt.isMeshBasicMaterial || em > 0.05)) continue;
          if (SRC.test(mt.name || '') || SRC.test(o.name || '') || (mt.name === 'paper' && mt.emissiveMap)) continue;
          (o.userData.bakedLightFrom ? bakedLit : selfLit).push(o.name || mt.name);
        }
      });
      return {
        selfLitDecals: selfLit.length, selfLitList: selfLit.slice(0, 8), bakedLit, farLights: stats.farLights,
        roof: { normalsDown: stats.normalsDown, cornerLiftRatio: +stats.cornerLiftRatio.toFixed(2), hipSpeckles: stats.hipSpeckles, topVerts: stats.topVerts },
        sweptRoofs: stats.sweptRoofs, doorEyes: stats.doorEyes, doorEyeDiscs: stats.doorEyeDiscs,
        lanternHeightMax: +lanternStats.heightMax.toFixed(3), lanternHeightMin: +lanternStats.heightMin.toFixed(3),
        lanternsUnattached: lanternStats.unattached, lanternsUnattachedGroups: lanternStats.unattachedGroups || [], lanternSupportGapMax: +lanternStats.gapMax.toFixed(3), lanternCords: lanternStats.cords,
        lanternColdShare: +(lanternStats.cold / Math.max(1, lanternItems.length)).toFixed(3),
        lanternsNearShop: lanternItems.filter((it) => it.pivot.x > -8 && it.pivot.x < 6.5 && it.group !== 'interior').length,
        sampanLength: Math.min(...boats.map((b) => b.length)), sampanLengths: boats.map((b) => b.length),
        sampanYawMaxDeg: +Math.max(...boats.map((b) => Math.abs(b.baseYaw) / DEG)).toFixed(1), sampanBeam: +Math.min(...boats.map((b) => b.beam)).toFixed(2),
        boatQuayOverlaps: boats.filter((b) => b.quayOverlap).length,
        distinctFacadeShare: +(new Set(frontSigs.map((f) => f.sig)).size / Math.max(1, frontSigs.length)).toFixed(3), fronts: frontSigs.length,
        distinctFacadeShareRow: +(new Set(frontSigs.filter((f) => !/^f\d/.test(f.id)).map((f) => f.sig)).size / Math.max(1, frontSigs.filter((f) => !/^f\d/.test(f.id)).length)).toFixed(3),
        treeLanterns: lanternItems.filter((it) => it.group === 'tree').length, wireLanterns: lanternItems.filter((it) => it.group === 'wire').length,
        treeLanternsWhite: lanternItems.filter((it) => (it.group === 'tree' || it.group === 'wire') && it.color === 'white').length,
        identicalJarsPerShelf: jarStats.identicalMax, jarsPerShelf: jarStats.perShelf, lowerCornerLiftRatio: +(stats.lowerCornerLiftRatio ?? 0).toFixed(2),
        sampanNearCamDist: (() => { const b = boats.find((x) => x.near); return b && ctx.camera ? +ctx.camera.position.distanceTo(b.group.position).toFixed(2) : null; })(),
        lanterns: lanternItems.length, lanternDriver: layout.lanterns.driver, swayPhase: layout.lanterns.driver === 'town' ? +(simT * 1.3).toFixed(4) : null, boats: boats.length,
        drawCalls: calls, triangles: Math.round(tris), overlaps, q: ctx.q,
        // round 4
        facadeQuadsOutside: fc.bad, facadeQuadsOutsideList: fc.list.slice(0, 8), facadeQuads: facadeRecs.length,
        gateRidgeRatio: +gateRidge.ratio.toFixed(3), gateRidgeY: +gateRidge.gate.toFixed(2), gateNeighbourRidgeY: +gateRidge.nb.toFixed(2),
        boatsWithoutRope: boats.filter((b, i) => !ropes.some((r) => r.boat === i && r.tieDist < 0.05 && r.from.distanceTo(r.to) < 6)).length,
        lanternPairsIntersecting: lanternOverlap.pairs3D, lanternPairsOverlapWindowView: lanternOverlap.pairsWindow, lanternsMovedApart: lanternOverlap.moved, lanternsShrunk: lanternOverlap.shrunk || 0, lanternsDroppedOverlap: lanternOverlap.dropped,
        canopyLitCards: canopyLit ? canopyLit.count : 0,
        // round 5
        shutteredUpperHouses: [...shutteredUpper].filter((id) => !/^f\d/.test(id)).length, shutteredUpperFillers: [...shutteredUpper].filter((id) => /^f\d/.test(id)).length,
        shutteredUpperIds: [...shutteredUpper].filter((id) => !/^f\d/.test(id)), halfOpenWindows: stats.halfOpenWindows || 0,
        lightsWithoutFixture: fixtureCheck.bad, lightsWithoutFixtureList: fixtureCheck.list.slice(0, 8), glowPieces: glowChunks.length, litLeafCardsFar: fixtureCheck.cardsFar,
        shopGlowPlaneGap: +((shopInfo.window.max.z + 0.02) - shopInfo.frameFaceZ).toFixed(3),
        interiorHeightMismatch: +Math.abs(shopInfo.ceilingY - shopInfo.groundStoreyTop).toFixed(3), interiorCeilingY: shopInfo.ceilingY, groundStoreyTopY: shopInfo.groundStoreyTop,
        quayPeople: people.filter((q) => q.kind !== 'parkedBicycle').length, parkedBicycles: people.filter((q) => q.kind === 'parkedBicycle').length,
        quayBlocks: stats.quayBlocks || 0, lowerRoofRows: stats.lowerRoofRows || 0, gateBodyWidth: 6.8,
      };
    },
    dispose() {
      root.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.isInstancedMesh && o.dispose) o.dispose(); });
      for (const L of cutLayers) L.mesh.geometry.dispose();
      for (const m of ownedMats) m.dispose();
      for (const t of ownedTex) t.dispose();
      scene.remove(root); scene.remove(cut);
    },
    onContextRestored() { for (const t of ownedTex) t.needsUpdate = true; },
  };
  return api;
}
