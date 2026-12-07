// Creekside Forge — shared helpers for the shed and its props (owner B3 "Shed and wear").
// Geometry builder (boxes / hexahedra with UVs in metres, lofts), GLSL noise for render-time masks, and one
// onBeforeCompile patcher that gives every patched material world/object positions and its own program cache key.

// ---------------------------------------------------------------------------------------------------------------
// geometry
// ---------------------------------------------------------------------------------------------------------------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Accumulates flat-shaded quads with UVs in metres and a per-piece `aux` (vec2: random, kind). */
export class Builder {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.aux = []; this.idx = []; this.n = 0; }
  quad(a, b, c, d, { grain = [0, 1, 0], off = [0, 0], aux = [0, 0], flip = false } = {}) {
    let nrm = norm(cross(sub(b, a), sub(d, a)));
    if (flip) { [b, d] = [d, b]; nrm = nrm.map((x) => -x); }
    const g = norm(grain);
    let ax, ay;
    if (Math.abs(dot(nrm, g)) < 0.7) { ay = g; ax = norm(cross(g, nrm)); }       // side grain: v along the grain
    else { ax = Math.abs(nrm[1]) < 0.9 ? norm(cross([0, 1, 0], nrm)) : [1, 0, 0]; ay = norm(cross(nrm, ax)); } // end grain
    const base = this.n;
    for (const p of [a, b, c, d]) {
      this.pos.push(p[0], p[1], p[2]); this.nor.push(nrm[0], nrm[1], nrm[2]);
      this.uv.push(dot(p, ax) + off[0], dot(p, ay) + off[1]); this.aux.push(aux[0], aux[1]);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    this.n += 4;
  }
  /** c: 8 corners, order 0 (---) 1 (+--) 2 (++-) 3 (-+-) 4 (--+) 5 (+-+) 6 (+++) 7 (-++). skip: face names to leave out. */
  hexa(c, opt = {}, skip = []) {
    const F = { nz: [1, 0, 3, 2], pz: [4, 5, 6, 7], nx: [0, 4, 7, 3], px: [5, 1, 2, 6], ny: [0, 1, 5, 4], py: [3, 7, 6, 2] };
    for (const [k, q] of Object.entries(F)) if (!skip.includes(k)) this.quad(c[q[0]], c[q[1]], c[q[2]], c[q[3]], opt);
  }
  /** axis-aligned box from min/max (optionally a transform fn applied to corners); grain defaults to the longest axis */
  box(x0, y0, z0, x1, y1, z1, opt = {}, skip = []) {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    const grain = opt.grain || (dx >= dy && dx >= dz ? [1, 0, 0] : dy >= dz ? [0, 1, 0] : [0, 0, 1]);
    let c = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    if (opt.tf) c = c.map(opt.tf);
    this.hexa(c, { ...opt, grain: opt.tf && opt.tfDir ? opt.tfDir(grain) : grain }, skip);
  }
  geometry(THREE) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aux', new THREE.Float32BufferAttribute(this.aux, 2));
    g.setIndex(this.idx);
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
}

/**
 * Loft of rounded rectangles stacked along y (anvil body, hammer heads). levels: [{ y, x0, x1, hw, r }].
 * Smooth normals; uv = (perimeter metres, y metres). Caps: 'bottom' | 'top' | both.
 */
export function loftRoundRect(THREE, levels, { seg = 4, caps = ['bottom'] } = {}) {
  const ring = (L) => {
    const pts = [], r = Math.min(L.r, L.hw - 1e-4, (L.x1 - L.x0) / 2 - 1e-4);
    const cs = [[L.x1 - r, L.hw - r, 0], [L.x0 + r, L.hw - r, Math.PI / 2], [L.x0 + r, -L.hw + r, Math.PI], [L.x1 - r, -L.hw + r, 1.5 * Math.PI]];
    for (const [cx, cz, a0] of cs) for (let i = 0; i <= seg; i++) { const a = a0 + (i / seg) * Math.PI / 2; pts.push([cx + r * Math.cos(a), cz + r * Math.sin(a)]); }
    return pts;
  };
  const rings = levels.map(ring), N = rings[0].length;
  const pos = [], uv = [], idx = [];
  levels.forEach((L, k) => {
    let per = 0;
    rings[k].forEach((p, i) => { if (i) per += Math.hypot(p[0] - rings[k][i - 1][0], p[1] - rings[k][i - 1][1]); pos.push(p[0], L.y, p[1]); uv.push(per, L.y); });
    pos.push(rings[k][0][0], L.y, rings[k][0][1]); uv.push(per + Math.hypot(rings[k][0][0] - rings[k][N - 1][0], rings[k][0][1] - rings[k][N - 1][1]), L.y);
  });
  const M = N + 1;
  for (let k = 0; k < levels.length - 1; k++) for (let i = 0; i < N; i++) {
    const a = k * M + i, b = a + 1, c = a + M, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // seam: average the duplicated first/last column normals
  const n = g.attributes.normal;
  for (let k = 0; k < levels.length; k++) {
    const a = k * M, b = k * M + N;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
  }
  const parts = [g];
  for (const which of caps) {
    const k = which === 'top' ? levels.length - 1 : 0;
    const L = levels[k], shape = new THREE.Shape(rings[k].map(([x, z]) => new THREE.Vector2(x, -z)));
    const cg = new THREE.ShapeGeometry(shape);
    cg.rotateX(which === 'top' ? -Math.PI / 2 : Math.PI / 2);
    // ShapeGeometry lies in xy; after rotation its y = 0 plane holds the cap: move to the level
    const p = cg.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, L.y);
    if (which === 'bottom') { for (let i = 0; i < p.count; i++) p.setZ(i, -p.getZ(i)); cg.index && cg.index.array.reverse(); }
    cg.computeVertexNormals();
    parts.push(cg);
  }
  return parts;
}

/** merge non-indexed or indexed geometries with the same attributes (position, normal, uv) */
export function merge(THREE, geos) {
  const pos = [], nor = [], uv = [], idx = [];
  let base = 0;
  for (const g0 of geos) {
    const g = g0.index ? g0 : g0.setIndex([...Array(g0.attributes.position.count).keys()]);
    const p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i));
      uv.push(t ? t.getX(i) : 0, t ? t.getY(i) : 0);
    }
    for (const i of g.index.array) idx.push(i + base);
    base += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// GLSL
// ---------------------------------------------------------------------------------------------------------------
export const GLSL_COMMON = /* glsl */ `
float b3h13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float b3h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 b3h22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float b3vn(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(b3h13(i), b3h13(i + vec3(1, 0, 0)), f.x), mix(b3h13(i + vec3(0, 1, 0)), b3h13(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(b3h13(i + vec3(0, 0, 1)), b3h13(i + vec3(1, 0, 1)), f.x), mix(b3h13(i + vec3(0, 1, 1)), b3h13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float b3fbm(vec3 p) { return 0.55 * b3vn(p) + 0.28 * b3vn(p * 2.03 + 7.1) + 0.17 * b3vn(p * 4.07 - 3.3); }
vec3 b3L(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }
// rust spreading from sources (weathering.md §3): d = distance to the nearest source (m); spread grows with wear and
// saturates; two octaves of rough noise break the front. Returns rust cover 0..1 and (out) the thin dark front line.
float b3rustFront(float d, vec3 p, float spread, float rough, out float frontLine) {
  float n = b3fbm(p * 38.0) - 0.5, n2 = b3vn(p * 140.0) - 0.5;
  float f = d - spread + rough * (n * 1.0 + n2 * 0.35);
  float aa = max(fwidth(f), 1e-5);
  frontLine = exp(-pow(f / max(0.0015, aa), 2.0));
  return 1.0 - smoothstep(-aa, aa, f);
}
`;

/**
 * Patch a MeshStandard/Physical material: varyings vLp (object space), vWp (world), vWn (world normal), optional aux;
 * `decl` goes before main in the fragment shader; `afterMap`, `afterRough`, `afterMetal`, `afterNormal` are fragment
 * snippets inserted after those includes. Sets its own customProgramCacheKey.
 */
export function patch(material, key, { uniforms = {}, decl = '', afterMap = '', afterRough = '', afterMetal = '', afterNormal = '', aux = false, vertexExtra = '' } = {}) {
  material.userData.b3uniforms = uniforms;
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLp; varying vec3 vWp; varying vec3 vWn;${aux ? '\nattribute vec2 aux; varying vec2 vAux;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvLp = transformed;\n{ vec4 wp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n wp = instanceMatrix * wp;\n#endif\n vWp = (modelMatrix * wp).xyz; vWn = normalize(mat3(modelMatrix) * objectNormal); }${aux ? '\nvAux = aux;' : ''}\n${vertexExtra}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLp; varying vec3 vWp; varying vec3 vWn;${aux ? ' varying vec2 vAux;' : ''}\n${GLSL_COMMON}\n${decl}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${afterMap}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${afterRough}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${afterMetal}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${afterNormal}`);
    material.userData.shader = sh;
  };
  material.customProgramCacheKey = () => `b3:${key}`;
  material.needsUpdate = true;
  return material;
}

/** Shared rust layer for ferrous parts: afterMap computes `rustC` (cover) from a `float b3src(vec3 lp)` the caller defines. */
export const RUST_AFTER_MAP = /* glsl */ `
float rustLine = 0.0;
float rustD = b3src(vLp);
float rustC = b3rustFront(rustD, vLp, uSpread, uRough, rustLine);
{
  float g = b3vn(vLp * 260.0), old = b3fbm(vLp * 22.0 + 4.0);
  vec3 young = b3L(0.62, 0.33, 0.14), aged = b3L(0.30, 0.14, 0.07);
  vec3 rustCol = mix(young, aged, smoothstep(0.35, 0.7, old + 0.25 * (1.0 - smoothstep(-0.01, 0.0, rustD - uSpread)))) * (0.8 + 0.35 * g);
  diffuseColor.rgb = mix(diffuseColor.rgb, rustCol, rustC);
  diffuseColor.rgb *= 1.0 - 0.45 * rustLine * (1.0 - rustC * 0.5);   // thin dark line at the front
}
`;
export const RUST_AFTER_ROUGH = /* glsl */ `roughnessFactor = mix(roughnessFactor, 0.88 + 0.08 * b3vn(vLp * 300.0), rustC);`;
export const RUST_AFTER_METAL = /* glsl */ `metalnessFactor = mix(metalnessFactor, 0.0, rustC);`;
