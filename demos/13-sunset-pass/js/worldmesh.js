// Meshes of the world, built from world.js data: terrain slab in chunks along the road (strata on its sides), road
// ribbon, stream and bridge, props and landmarks, far valley floor. Static geometry is merged per chunk: one draw call
// per chunk (+ its shadow), one for the water, one for the far floor.
import * as THREE from 'three';
import { G, clamp, lerp, smooth, TAU, PI } from './state.js';
import { Soup, L, C, mixC, mulC, fbm, vnoise, gDome, reseedSoup } from './soup.js';
import { COL, MAT } from './look.js';
import { toW, toAB, SLAB, STREAM, SWITCH, TEMPLE, FALLS } from './world.js';
import { mulberry32 } from './lib/game-core.js';

const CHUNK = 30;
const CLIFF_UVS = 0.3;          // rock texels per world unit on cliffs: 19 vs the ground's 16 (cliff faces are seen more face-on)

// Planar UVs on each triangle's own plane (horizontal tangent, bitangent up the face). Soup's axis projection stretches
// faces that run at 45° to the world axes by √2 (every cliff along this road), which smeared the rock texels; one texel
// density everywhere (scenewright-materials recipes/texel-art-textures.md).
function faceUVs(S, from, uvs) {
  const P = S.P, U = S.U;
  for (let v = from; v + 2 < S.verts; v += 3) {
    const o = v * 3, ax = P[o + 3] - P[o], ay = P[o + 4] - P[o + 1], az = P[o + 5] - P[o + 2], bx = P[o + 6] - P[o], by = P[o + 7] - P[o + 1], bz = P[o + 8] - P[o + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    let tx = -nz, tz = nx; const tl = Math.hypot(tx, tz); if (tl < 1e-4) continue; tx /= tl; tz /= tl;
    let wx = ny * tz, wy = nz * tx - nx * tz, wz = -ny * tx; if (wy < 0) { wx = -wx; wy = -wy; wz = -wz; }   // n × t, pointing up
    for (let k = 0; k < 3; k++) { const q = (v + k) * 3; U[(v + k) * 2] = (P[q] * tx + P[q + 2] * tz) * uvs; U[(v + k) * 2 + 1] = (P[q] * wx + P[q + 1] * wy + P[q + 2] * wz) * uvs; }
  }
}

export function buildWorldMeshes(W, scene) {
  reseedSoup(1313);
  const group = new THREE.Group(); group.name = 'world';
  const nChunks = Math.ceil((SLAB.a1 - SLAB.a0) / CHUNK), soups = [];
  for (let i = 0; i < nChunks; i++) soups.push(new Soup());
  const chunkOf = (a) => soups[clamp(Math.floor((a - SLAB.a0) / CHUNK), 0, nChunks - 1)];
  const T = makeTemplates();

  // ---------------------------------------------------------------- terrain
  const roadH = (a, b) => { const n = {}; W.nearestAB(a, b, n); return n; };
  // plaza paving with a ragged edge (r3b): the side edge wanders ±1.2 u plus ±0.5 u per spot, the entry edge ±1.5 u
  const plaza = (a, b) => a > TEMPLE.plazaA0 + (vnoise(b * 0.5, 2, 91) - 0.5) * 3 && a < TEMPLE.plazaA1 + 6
    && Math.abs(b) < 12.6 + (vnoise(a * 0.45, b > 0 ? 3 : 4, 93) - 0.5) * 2.4 + (vnoise(a * 2.1, b * 2.1, 95) - 0.5);
  const vcol = (a, b, h, n) => {
    const rel = h - n.h, f1 = fbm(a * 0.07, b * 0.07, 21), f2 = fbm(a * 0.21 + 3, b * 0.19, 23);
    // three low-frequency grass tones (olive / mid / warm dry) with soft 1 u edges, small variation on top
    // (thresholds sit close to the fbm median so all three tones cover real area, not one tone with rare patches)
    // round 3: patches ~6–12 u (were ~30 u, wider than the view, so every view looked one flat tone)
    // (r3b: olive tone only in the rarest patches and the old ±7 % spread: the wider spread and more olive muted the frame)
    const mac = fbm(a * 0.075 + 11, b * 0.09, 29), t1 = smooth(0.36, 0.41, mac), t2 = smooth(0.52, 0.57, mac);
    let c = mixC(mixC(COL.gA, COL.gB, t1), COL.gC, t2); c = mulC(c, 0.93 + 0.14 * f1); c = mixC(c, COL.ochre, smooth(0.62, 0.8, f2) * 0.2);
    if (n.d < n.hw) c = mixC(c, COL.grassDry, 0.16 * smooth(n.hw, 3, n.d));
    if (rel > 1.2) c = mixC(c, mixC(COL.clB, COL.clA, vnoise(a * 0.2, h, 4)), smooth(1.2, 2.6, rel));
    if (h < -0.7) c = mixC(c, mulC(COL.earthD, 0.9), smooth(-0.7, -1.4, h));
    if (plaza(a, b)) {
      // flags: tint patches at two scales (breaks the 4 u texture period), dirt and moss along the edges and at pillar bases
      const p1 = fbm(a * 0.16 + 5, b * 0.16, 51), p2 = vnoise(a * 0.55, b * 0.55, 53);
      c = mixC(mixC(COL.flag, COL.flagD, p1 * 0.75), COL.clC, smooth(0.6, 0.9, p2) * 0.3);       // warm sandstone tint, not lilac
      c = mixC(c, mulC(COL.earth, 0.95), smooth(0.55, 0.75, fbm(a * 0.3, b * 0.3, 55)) * 0.3);
      const edge = smooth(9.5, 12.5, Math.abs(b)) + pillarNear(a, b);
      c = mixC(c, COL.moss, clamp(edge, 0, 1) * (0.35 + 0.35 * p2));
      // flagstone path: ragged edge (half-width wanders 1.6–3.0 u), tone varies along the path, hardly across it (no
      // lengthwise bands at the 1 u vertex columns)
      if (Math.abs(b) < pathW(a, b)) c = mixC(mixC(COL.clC, COL.flag, 0.45), COL.clB, 0.15 + 0.3 * vnoise(a * 0.45, b * 0.12, 53));
    }
    return c;
  };
  // path half-width wanders 1.6–3.0 u along the path plus a per-spot jitter of ±0.8 u: whole flagstones in or out
  const pathW = (a, b) => 2.3 + (vnoise(a * 0.6, 5, 87) - 0.5) * 1.4 + (vnoise(a * 2.3, b * 2.3, 89) - 0.5) * 1.6;
  const pillars = W.props.filter((p) => p.type === 'pillar' || p.type === 'pillarBroken' || p.type === 'statue' || p.type === 'brazier').map((p) => toAB(p.x, p.z));
  const pillarNear = (a, b) => { let k = 0; for (const [pa, pb] of pillars) k = Math.max(k, smooth(2.2, 1.0, Math.hypot(a - pa, b - pb))); return k; };
  for (let ci = 0; ci < nChunks; ci++) {
    const S = soups[ci], a0 = SLAB.a0 + ci * CHUNK, a1 = Math.min(SLAB.a1, a0 + CHUNK), step = 1;
    const nb = Math.round((SLAB.b1 - SLAB.b0) / step), na = Math.round((a1 - a0) / step);
    const V = [];
    for (let j = 0; j <= nb; j++) for (let i = 0; i <= na; i++) {
      const a = a0 + i * step, b = SLAB.b0 + j * step, h = W.terrainAB(a, b), n = roadH(a, b);
      // cliff vertices wander sideways a little so steep edges stop reading as a grid staircase
      const jk = smooth(1.0, 2.2, h - n.h) * (j > 0 && j < nb ? 0.42 : 0);
      const [x, z] = toW(a + (vnoise(a * 0.9, b * 0.9, 61) - 0.5) * jk, b + (vnoise(a * 0.9 + 7, b * 0.9, 62) - 0.5) * jk);
      V.push([x, h, z, vcol(a, b, h, n)]);
    }
    const at = (i, j) => V[j * (na + 1) + i];
    for (let j = 0; j < nb; j++) for (let i = 0; i < na; i++) {
      const p00 = at(i, j), p10 = at(i + 1, j), p01 = at(i, j + 1), p11 = at(i + 1, j + 1);
      const a = a0 + (i + 0.5) * step, b = SLAB.b0 + (j + 0.5) * step;
      const steep = Math.max(Math.abs(p00[1] - p11[1]), Math.abs(p10[1] - p01[1])) > 1.1;
      const pz = plaza(a, b), layer = pz ? (Math.abs(b) < pathW(a, b) ? L.mason : L.cobble) : steep ? L.rock : L.dirt, rough = pz ? 0.8 : 0.95;
      let q00 = p00, q10 = p10, q01 = p01, q11 = p11, fc = null;
      if (steep) {
        // cliff face: horizontal strata by height, per-face value noise in 4 steps, darker the more vertical, warm lip on top
        const cy = (p00[1] + p10[1] + p01[1] + p11[1]) / 4, n = roadH(a, b), out = b < 0 ? -1 : 1;
        const band = Math.floor((cy + vnoise(a * 0.13, 3, 63) * 0.9) / 1.05), sc = [COL.clA, COL.clB, COL.clC, COL.clD][((band % 4) + 4) % 4];
        const q = Math.floor(vnoise(a * 0.7 + cy, b * 0.7, 64) * 3.99) / 3, dz = Math.max(Math.abs(p00[1] - p11[1]), Math.abs(p10[1] - p01[1]));
        fc = mulC(sc, (0.84 + 0.2 * q) * (1.06 - 0.14 * smooth(1.1, 2.6, dz)));
        if (cy - n.h > 1.4 && W.terrainAB(a, b + out * 1.3) - Math.max(p00[1], p10[1], p01[1], p11[1]) < 0.35) fc = mixC(fc, COL.clLip, 0.7);
        q00 = p00.slice(0, 3); q10 = p10.slice(0, 3); q01 = p01.slice(0, 3); q11 = p11.slice(0, 3);
      }
      // (a,b) is a left-handed frame in world: wind so normals point up
      const v0 = S.verts;
      if ((i + j) & 1) { S.tri(q00, q01, q10, fc, layer, rough); S.tri(q10, q01, q11, fc, layer, rough); }
      else { S.tri(q00, q01, q11, fc, layer, rough); S.tri(q00, q11, q10, fc, layer, rough); }
      if (steep) faceUVs(S, v0, CLIFF_UVS);
    }
  }
  // strata sides of the slab (left/right edges along a, front/back edges along b)
  const strata = (S, pts, outX, outZ) => {
    // pts: [[x, ytop, z], ...] along the edge; quads down to the valley floor in colour bands
    for (let k = 0; k < pts.length - 1; k++) {
      const p = pts[k], q = pts[k + 1], top = Math.min(p[1], q[1]);
      let y = SLAB.bottom, band = 0;
      const levels = [];
      while (y < top - 0.01) { levels.push(y); y += 1.1 + 0.7 * vnoise(band * 1.7, 3, 9); band++; }
      levels.push(top);
      for (let l = 0; l < levels.length - 1; l++) {
        const y0 = levels[l], y1 = levels[l + 1], bi = l + Math.floor(vnoise(p[0] * 0.08, p[2] * 0.08, 2) * 2);
        const col = [COL.strataA, COL.strataB, COL.strataC, COL.earthD, COL.clD][bi % 5];
        const c2 = mulC(col, 0.92 + 0.12 * vnoise(k * 0.3, l, 5));
        const yy1 = l === levels.length - 2 ? null : y1;
        const A = [p[0], y0, p[2]], B = [q[0], y0, q[2]], Cq = [q[0], yy1 === null ? q[1] : y1, q[2]], D = [p[0], yy1 === null ? p[1] : y1, p[2]];
        // outward facing
        const nx = (B[2] - A[2]), nz = -(B[0] - A[0]), sgn = nx * outX + nz * outZ < 0 ? 1 : -1;
        const v0 = S.verts;
        if (sgn > 0) S.quad(A, B, Cq, D, c2, L.rock, 0.95); else S.quad(A, D, Cq, B, c2, L.rock, 0.95);
        faceUVs(S, v0, CLIFF_UVS);
      }
    }
  };
  for (const [b, out] of [[SLAB.b0, -1], [SLAB.b1, 1]]) {
    for (let ci = 0; ci < nChunks; ci++) {
      const a0 = SLAB.a0 + ci * CHUNK, a1 = Math.min(SLAB.a1, a0 + CHUNK), pts = [];
      for (let a = a0; a <= a1 + 1e-6; a += 1) { const [x, z] = toW(a, b); pts.push([x, W.terrainAB(a, b), z]); }
      const [ox, oz] = toW(0, out); strata(soups[ci], pts, ox, oz);
    }
  }
  for (const [a, out] of [[SLAB.a0, -1], [SLAB.a1, 1]]) {
    const pts = []; for (let b = SLAB.b0; b <= SLAB.b1 + 1e-6; b += 1) { const [x, z] = toW(a, b); pts.push([x, W.terrainAB(a, b), z]); }
    const [ox, oz] = toW(out, 0); strata(chunkOf(a), pts, ox, oz);
  }

  // ---------------------------------------------------------------- road ribbon
  {
    const { RA, RB, RS, N } = W.road, OFF = [-2.6, -1.75, -1.0, 0, 1.0, 1.75, 2.6];
    const br = W.bridge, SPANS = [[-6, 8], [111, 131], [160, 170]];
    // cobble weight with a ragged, worn edge: the boundary wanders ±1.3 u across the road and blends over ~1.5 u
    const flagK = (a, o) => { const e = a + (vnoise(o * 1.1 + 3, a * 0.35, 71) - 0.5) * 2.6; let k = 0; for (const [lo, hi] of SPANS) k = Math.max(k, smooth(lo - 0.8, lo + 0.8, e) * smooth(hi + 0.8, hi - 0.8, e)); return k; };
    const flagA = (a) => flagK(a, 0) > 0.5;
    let prev = null;
    for (let i = 0; i < N; i += 2) {
      const a = RA[i], b = RB[i];
      if (a < SLAB.a0 + 0.5 || a > TEMPLE.plazaA0 + 1) { prev = null; continue; }
      const p = W.roadAt(RS[i]), nx = -p.tz, nz = p.tx, row = [];
      for (const o of OFF) {
        const x = p.x + nx * o, z = p.z + nz * o, edge = Math.abs(o) > 2.2, rut = Math.abs(Math.abs(o) - 1.0) < 0.01;
        const f = fbm(a * 0.3, o * 0.4 + b * 0.1, 31);
        let c = mixC(COL.road, COL.roadL, f * 0.6); if (rut) c = mixC(c, COL.roadD, 0.5); if (edge) c = mixC(c, COL.grassDry, 0.55);
        const fk = flagK(a, o);
        if (fk > 0) { let cf = mixC(COL.flag, COL.flagD, f); if (edge) cf = mixC(cf, COL.gB, 0.4); c = mixC(mixC(c, COL.roadD, 0.35 * (1 - Math.abs(fk * 2 - 1))), cf, fk); }
        row.push([x, W.heightAt(x, z) + (edge ? 0.02 : 0.05), z, c]);
      }
      const onBridge = a > br.a0 - 0.1 && a < br.a1 + 0.1;
      if (prev && !onBridge && !prev.bridge) {
        const S = chunkOf(a);
        for (let k = 0; k < OFF.length - 1; k++) {
          // ragged road end at the bridge (r3b): each lane stops 0.1–1.7 u short, the bank shows between
          const jag = 0.1 + 1.6 * vnoise(k * 1.7, a > STREAM.a ? 3 : 5, 97);
          if (a > br.a0 - jag - 0.5 && a < br.a1 + jag + 0.5) continue;
          const A = prev.row[k], B = prev.row[k + 1], Cc = row[k + 1], D = row[k], layer = flagK(a - 0.5, (OFF[k] + OFF[k + 1]) / 2) > 0.5 ? L.cobble : L.dirt;
          S.tri(A, B, D, null, layer, 0.9); S.tri(B, Cc, D, null, layer, 0.9);
        }
      }
      prev = { row, bridge: onBridge };
    }
  }

  // ---------------------------------------------------------------- props (merged into their chunk)
  // grass tufts go in one mesh that receives but does not cast shadows: at golden hour every tuft cast a long dark tick
  const grassSoup = new Soup();
  for (const p of W.props) {
    const a = toAB(p.x, p.z)[0], S = p.type === 'tuft' ? grassSoup : chunkOf(a);
    drawProp(S, p, T, W);
  }
  // fences: rails between consecutive posts
  {
    const posts = W.props.filter((p) => p.type === 'fencePost');
    for (let k = 0; k < posts.length - 1; k++) {
      const p = posts[k], q = posts[k + 1], d = Math.hypot(q.x - p.x, q.z - p.z);
      if (p.run !== q.run || d > 3.2 || d < 0.5) continue;
      const S = chunkOf(toAB(p.x, p.z)[0]);
      for (const hy of [0.4, 0.8]) S.seg([p.x, p.y + hy, p.z], [q.x, q.y + hy, q.z], 0.055, 0.055, COL.woodL, { l: L.wood, n: 4 });
    }
  }
  {
    const rng = mulberry32(17), { N, RS } = W.road;
    for (let i = 0; i < N; i += 3) {
      const p = W.atS(RS[i], 0), a = toAB(p.x, p.z)[0], hw = W.road.RW[i];
      if (a < SLAB.a0 + 1 || a > TEMPLE.plazaA0 - 3 || Math.abs(a - STREAM.a) < STREAM.half + 1.5 || (a > SWITCH.a0 - 2 && a < SWITCH.a1)) continue;
      for (let k = 0; k < 2; k++) {
        if (rng() < 0.35) continue;
        const q = W.atS(RS[i] + (rng() - 0.5) * 1.4, -(hw + 0.7 + rng() * 1.6)), ab = toAB(q.x, q.z), nn = roadH(ab[0], ab[1]);
        const rel = W.terrainAB(ab[0], ab[1]) - nn.h; if (rel > 1.6 || W.excess(q.x, q.z) < 0.3) continue;
        const big = rng() < 0.18, r0 = big ? 0.45 + rng() * 0.35 : 0.12 + rng() * 0.16;
        chunkOf(ab[0]).rock(r0, q.x, W.terrainAB(ab[0], ab[1]) + r0 * 0.25, q.z, mixC(COL.clB, COL.clC, rng()), { sq: 0.7, d: big ? 1 : 0 });
      }
    }
  }
  for (const lm of W.landmarks) drawLandmark(chunkOf(toAB(lm.x, lm.z)[0]), lm, W, T);
  drawBridge(chunkOf(STREAM.a), W);

  for (let i = 0; i < nChunks; i++) {
    if (!soups[i].verts) continue;
    const m = new THREE.Mesh(soups[i].build(), MAT.world); m.castShadow = true; m.receiveShadow = true; m.name = 'chunk' + i;
    group.add(m);
  }
  // tuft normals point up: lit like the ground they grow from (side-lit blades went dark and read as ants)
  for (let k = 0; k < grassSoup.N.length; k += 3) { grassSoup.N[k] = 0; grassSoup.N[k + 1] = 1; grassSoup.N[k + 2] = 0; }
  if (grassSoup.verts) { const m = new THREE.Mesh(grassSoup.build(), MAT.world); m.castShadow = false; m.receiveShadow = true; m.name = 'tufts'; group.add(m); }

  // ---------------------------------------------------------------- water (one mesh) and far valley floor (one mesh)
  {
    const S = new Soup(), a0 = STREAM.a - STREAM.half - 2.0, a1 = STREAM.a + STREAM.half + 2.0, y = STREAM.water, st = 0.5;
    const vtx = (a, b) => {
      // falls: the water sheet follows the cascade bed where the gorge climbs into the left cliff (world.js FALLS)
      const g = W.terrainAB(a, b), inF = b < FALLS.b1, wy = inF ? Math.max(y, W.terrainAB(STREAM.a, b) + 0.07) : y, [x, z] = toW(a, b);
      return [x, wy, z, [clamp((wy - g) / 1.2, 0, 1), inF ? smooth(FALLS.b1, FALLS.b1 - 0.8, b) : 0, 0]];
    };
    for (let b = FALLS.b0; b < SLAB.b1 - 1e-6; b += st) for (let a = a0; a < a1 - 1e-6; a += st) {
      const p00 = vtx(a, b), p10 = vtx(a + st, b), p01 = vtx(a, b + st), p11 = vtx(a + st, b + st);
      if (Math.min(p00[3][0], p10[3][0], p01[3][0], p11[3][0]) <= 0 && Math.max(p00[3][0], p10[3][0], p01[3][0], p11[3][0]) <= 0) continue;   // all under the bank
      S.quad(p00, p01, p11, p10, null, L.plain, 0.5);
    }
    // waterfall off the right edge of the slab
    const [xa, za] = toW(a0 + 1.8, SLAB.b1 + 0.05), [xb, zb] = toW(a1 - 1.8, SLAB.b1 + 0.05), FC = [1, 1, 0];
    S.quad([xa, SLAB.bottom, za, FC], [xb, SLAB.bottom, zb, FC], [xb, y, zb, FC], [xa, y, za, FC], null, L.plain, 0.5);
    const m = new THREE.Mesh(S.build(), MAT.water); m.receiveShadow = true; m.name = 'water'; group.add(m);
  }
  {
    const S = new Soup(), y = SLAB.bottom, R0 = 260, n = 26, [cx, cz] = toW(100, 0);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x0 = cx - R0 + i * 2 * R0 / n, z0 = cz - R0 + j * 2 * R0 / n, x1 = x0 + 2 * R0 / n, z1 = z0 + 2 * R0 / n;
      const f = fbm(x0 * 0.02, z0 * 0.02, 41), c = mixC(mixC(COL.meadow, COL.ochre, smooth(0.4, 0.7, f)), COL.pine, smooth(0.62, 0.8, fbm(x0 * 0.05, z0 * 0.05, 43)) * 0.6);
      S.quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], c, L.dirt, 1);
    }
    const m = new THREE.Mesh(S.build(), MAT.world); m.receiveShadow = true; m.name = 'valleyFloor'; group.add(m);
  }
  scene.add(group);
  W.group = group;
  W.corridorTex = makeCorridorTexture(W);
  return group;
}

// Distance outside the play corridor as a texture in road space (R = excess / 40) for the tilt-shift pass.
function makeCorridorTexture(W) {
  const { NA, NB, EG, CELL } = W.grid, data = new Uint8Array(NA * NB * 4);
  for (let k = 0; k < NA * NB; k++) { const v = clamp(EG[k] / 40, 0, 1) * 255; data[k * 4] = v; data[k * 4 + 3] = 255; }
  // EG is stored [j * NA + i] with i along a and j along b → width NA (a), height NB (b)
  const tex = new THREE.DataTexture(data, NA, NB, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true;
  return { tex, a0: SLAB.a0 - CELL / 2, b0: SLAB.b0 - CELL / 2, sa: NA * CELL, sb: NB * CELL };
}

// ============================================================================================== templates
function makeTemplates() {
  const T = {};
  const rng = mulberry32(99), r = (a, b) => a + (b - a) * rng();
  T.pine = []; for (let v = 0; v < 3; v++) {
    const S = new Soup(), h = r(4.6, 6.2);
    S.cyl(0.2, h * 0.32, 0, h * 0.16, 0, COL.bark, { n: 6, l: L.wood, rt: 0.75 });
    const tiers = 3 + (v === 2 ? 1 : 0);
    for (let k = 0; k < tiers; k++) {
      const f = k / tiers, y = h * (0.22 + f * 0.62), rad = (1.55 - f * 1.05) * r(0.9, 1.1), hh = h * 0.36;
      const c = mixC(COL.pineD, COL.pineL, 0.25 + f * 0.55);
      S.cone(rad, hh, 0, y + hh / 2, 0, c, { n: 7, l: L.thatch, rough: 0.95, sway: 0.15 + f * 0.35, r: [0, r(0, 6), 0] });
    }
    T.pine.push(S);
  }
  // Broadleaf (birch) crowns: five distinct silhouettes (tall oval, wide round, two-lobed, lopsided, young), trunks vary
  // in height, lean and tint; instances add rotation and scale (drawProp).
  T.birch = []; for (let v = 0; v < 5; v++) {
    const S = new Soup(), h = [4.8, 3.6, 4.2, 4.4, 3.0][v] * r(0.9, 1.1), lean = r(-0.1, 0.1), tx = Math.sin(lean) * h * 0.7;
    S.cyl(0.13 * (v === 4 ? 0.75 : 1), h * 0.5, tx / 2, h * 0.25, 0, mixC(COL.birchBark, COL.cloth, rng() * 0.5), { n: 6, l: L.bone, rt: 0.75, r: [0, 0, -lean] });
    for (let k = 0; k < 3; k++) S.box(0.14, 0.05, 0.02, tx * (0.2 + k * 0.17) / 0.7, h * (0.2 + k * 0.17), 0.12, COL.black, { r: [0, k * 2, 0], jit: 0 });
    const lobes = [
      [[0, 0.78, 0, 0.8, [0.8, 1.25, 0.8]], [0.15, 1.02, 0.1, 0.62, [0.85, 1.1, 0.85]], [-0.2, 0.62, -0.15, 0.55, [1, 0.9, 1]]],          // tall oval
      [[0, 0.8, 0, 1.0, [1.25, 0.72, 1.25]], [0.7, 0.74, 0.3, 0.62, [1, 0.8, 1]], [-0.6, 0.76, -0.4, 0.66, [1, 0.8, 1]], [0.1, 0.95, -0.6, 0.5, [1, 0.8, 1]]],   // wide round
      [[-0.55, 0.8, 0, 0.72, [1, 0.95, 1]], [0.6, 0.9, 0.1, 0.78, [1, 1, 1]], [0, 1.08, 0, 0.45, [1, 1, 1]]],                          // two lobes
      [[0.55, 0.85, 0.2, 0.9, [1.05, 0.9, 1]], [0.95, 0.65, -0.2, 0.55, [1, 0.85, 1]], [0.1, 0.62, 0.35, 0.42, [1, 1, 1]]],              // lopsided
      [[0, 0.82, 0, 0.62, [0.95, 1.05, 0.95]], [0.25, 0.7, 0.2, 0.4, [1, 1, 1]]],                                                       // young
    ][v];
    // crowns 1.4× (round 2 read as poles): lobes bigger and spread wider, centred a little lower over the trunk
    // r3b: crowns 1.6× and low on a short trunk (round 3 still read as poles: trunk far below a small canopy)
    for (const [ox, oy, oz, rad, sc] of lobes) S.ico(rad * 1.6 * r(0.95, 1.08), tx + ox * 1.3, h * (oy * 0.62 + 0.2), oz * 1.3, mixC(COL.birch, COL.birchL, rng()), { d: 1, l: L.thatch, rough: 0.9, sway: 0.4, sc });
    T.birch.push(S);
  }
  T.bush = []; for (let v = 0; v < 2; v++) { const S = new Soup(); for (let k = 0; k < 3; k++) S.ico(r(0.35, 0.55), r(-0.35, 0.35), 0.28, r(-0.35, 0.35), mixC(COL.grassD, COL.pine, rng()), { d: 1, l: L.thatch, sway: 0.25, sc: [1, 0.8, 1] }); T.bush.push(S); }
  T.boulder = []; for (let v = 0; v < 3; v++) { const S = new Soup(); S.rock(1.05, 0, 0.45, 0, mixC(COL.stone, COL.stoneL, rng() * 0.5), { sq: 0.8 }); S.rock(0.5, 0.7, 0.18, 0.3, COL.stoneD, {}); T.boulder.push(S); }
  T.rockS = []; for (let v = 0; v < 2; v++) { const S = new Soup(); S.rock(0.55, 0, 0.2, 0, mixC(COL.stone, COL.stoneD, rng()), { sq: 0.7 }); T.rockS.push(S); }
  { const S = new Soup(); S.box(1.2, 1.2, 1.2, 0, 0.6, 0, COL.wood, { l: L.wood }); for (const y of [0.08, 1.12]) S.box(1.26, 0.12, 1.26, 0, y, 0, COL.woodD, { l: L.wood }); S.box(1.26, 0.12, 0.12, 0, 0.6, 0.6, COL.woodD, { l: L.wood, r: [0, 0, 0.78] }); T.crate = S; }
  { const S = new Soup(); S.merge(T.crate, { p: [-0.25, 0, 0] }); S.merge(T.crate, { p: [0.15, 1.2, 0.05], ry: 0.3, s: 0.8 }); S.box(0.9, 0.9, 0.9, 0.55, 0.45, 0.1, COL.woodL, { l: L.wood }); T.crateStack = S; }
  { const S = new Soup(); S.cyl(0.5, 1.15, 0, 0.58, 0, COL.wood, { n: 10, l: L.wood }); for (const y of [0.2, 0.95]) S.cyl(0.53, 0.08, 0, y, 0, COL.iron, { n: 10, l: L.metal, rough: 0.5 }); T.barrel = S; }
  { const S = new Soup(); S.cyl(0.55, 0.6, 0, 0.3, 0, COL.bark, { n: 8, l: L.wood, rt: 0.9 }); S.cyl(0.5, 0.04, 0, 0.61, 0, COL.woodL, { n: 8, l: L.wood }); T.stump = S; }
  { const S = new Soup(); S.box(1.4, 0.35, 1.4, 0, 0.17, 0, COL.stoneD, { l: L.mason }); S.cyl(0.55, 2.6, 0, 1.6, 0, COL.stone, { n: 8, l: L.mason }); S.box(1.3, 0.3, 1.3, 0, 3.05, 0, COL.stoneL, { l: L.mason }); T.pillar = S; }
  { const S = new Soup(); S.box(1.4, 0.35, 1.4, 0, 0.17, 0, COL.stoneD, { l: L.mason }); S.cyl(0.55, 1.3, 0, 0.95, 0, COL.stone, { n: 8, l: L.mason }); S.rock(0.45, 0.9, 0.2, 0.3, COL.stone, { l: L.mason }); T.pillarBroken = S; }
  T.wallLow = []; for (let v = 0; v < 3; v++) {
    const S = new Soup();
    for (let row = 0; row < 3; row++) for (let k = 0; k < 4; k++) {
      if (v > 0 && row === 2 && rng() < 0.5) continue;
      const w = 0.8 + rng() * 0.15; S.box(w, 0.42, 0.8, -1.2 + k * 0.8 + (row & 1) * 0.3 - 0.15, 0.22 + row * 0.42, 0, mixC(COL.stone, COL.stoneL, rng() * 0.6), { l: L.mason, jit: 0.08 });
    }
    T.wallLow.push(S);
  }
  { const S = new Soup(); S.box(0.5, 0.8, 0.3, 0, 0.4, 0, COL.stoneL, { l: L.mason }); S.box(0.56, 0.1, 0.36, 0, 0.84, 0, COL.stone, { l: L.mason }); S.box(0.3, 0.06, 0.02, 0, 0.55, 0.16, COL.red, { jit: 0 }); T.milestone = S; }
  {
    const S = new Soup();
    S.box(1.5, 0.3, 1.1, 0, 0.15, 0, COL.stoneD, { l: L.mason }); S.box(1.0, 1.1, 0.8, 0, 0.85, 0, COL.stone, { l: L.mason });
    S.box(0.5, 0.5, 0.1, 0, 0.95, 0.4, COL.black, { jit: 0 });                    // niche for the flame
    S.add(gDome(4, 2), { s: [1.05, 0.55, 0.85], p: [0, 1.4, 0], c: COL.roof, l: L.slate, r: [0, PI / 4, 0] });
    S.box(0.14, 0.3, 0.14, 0, 2.0, 0, COL.gold, { l: L.metal, rough: 0.4 });
    T.shrine = S;
  }
  {
    const S = new Soup();
    S.box(0.6, 0.25, 0.6, 0, 0.12, 0, COL.stoneD, { l: L.mason }); S.cyl(0.14, 1.0, 0, 0.75, 0, COL.stone, { n: 6, l: L.mason });
    S.box(0.55, 0.5, 0.55, 0, 1.5, 0, COL.lantern, { emis: 0.55, jit: 0 }); for (const sx of [-1, 1]) for (const sz of [-1, 1]) S.box(0.06, 0.52, 0.06, sx * 0.26, 1.5, sz * 0.26, COL.woodD, { l: L.wood });
    S.add(gDome(4, 2), { s: [0.55, 0.32, 0.55], p: [0, 1.76, 0], c: COL.roofD, l: L.slate, r: [0, PI / 4, 0] });
    T.lantern = S;
  }
  return T;
}

function drawProp(S, p, T, W) {
  const rng = mulberry32(p.seed + 7), pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const ry = -p.rot, at = [p.x, p.y, p.z];
  switch (p.type) {
    case 'pine': S.merge(pick(T.pine), { p: [p.x, p.y - 0.1, p.z], ry, s: p.s }); break;
    case 'birch': S.merge(pick(T.birch), { p: [p.x, p.y - 0.1, p.z], ry, s: p.s }); break;
    case 'bush': S.merge(pick(T.bush), { p: at, ry, s: p.s }); break;
    case 'boulder': S.merge(pick(T.boulder), { p: [p.x, p.y - 0.15, p.z], ry, s: p.s }); break;
    case 'rockS': S.merge(pick(T.rockS), { p: at, ry, s: p.s }); break;
    case 'crate': S.merge(T.crate, { p: at, ry, s: p.s }); break;
    case 'crateStack': S.merge(T.crateStack, { p: at, ry, s: p.s }); break;
    case 'barrel': S.merge(T.barrel, { p: at, ry, s: p.s }); break;
    case 'stump': S.merge(T.stump, { p: at, ry, s: p.s }); break;
    case 'pillar': S.merge(T.pillar, { p: at, ry, s: p.s }); break;
    case 'pillarBroken': S.merge(T.pillarBroken, { p: at, ry, s: p.s }); break;
    case 'wallLow': S.merge(T.wallLow[Math.floor((p.ruin || rng()) * 3)], { p: [p.x, p.y - 0.12, p.z], ry, s: p.s }); break;
    case 'milestone': S.merge(T.milestone, { p: at, ry }); break;
    case 'shrine': S.merge(T.shrine, { p: at, ry }); break;
    case 'lantern': S.merge(T.lantern, { p: at, ry }); break;
    case 'fencePost': S.box(0.16, 1.05, 0.16, p.x, p.y + 0.45, p.z, COL.woodD, { l: L.wood, r: [0, PI / 4, 0] }); break;
    case 'brazier': {                                                                  // stone foot, iron bowl, glowing coals
      S.box(0.7, 0.3, 0.7, p.x, p.y + 0.15, p.z, COL.stoneD, { l: L.mason }); S.cyl(0.16, 0.7, p.x, p.y + 0.65, p.z, COL.iron, { n: 6, l: L.metal, rough: 0.5 });
      S.cyl(0.5, 0.3, p.x, p.y + 1.1, p.z, COL.iron, { n: 8, l: L.metal, rough: 0.5, rt: 1.3 });
      S.cyl(0.46, 0.05, p.x, p.y + 1.25, p.z, C(0xb04a20), { n: 8, emis: 0.25, jit: 0 }); S.ico(0.16, p.x, p.y + 1.3, p.z, C(0xff9a40), { d: 0, emis: 0.3, jit: 0 });
      break;
    }
    case 'statue': {                                                                   // plinth and a blocky guardian with a spear
      const o = { l: L.mason }, rr = { ...o, r: [0, ry, 0] };
      S.box(1.5, 0.6, 1.5, p.x, p.y + 0.3, p.z, COL.stoneD, rr); S.box(1.2, 0.25, 1.2, p.x, p.y + 0.72, p.z, COL.stone, rr);
      S.box(0.7, 1.1, 0.45, p.x, p.y + 1.4, p.z, COL.stoneL, rr); S.box(0.95, 0.35, 0.55, p.x, p.y + 2.05, p.z, COL.stoneL, rr);
      S.box(0.42, 0.42, 0.42, p.x, p.y + 2.45, p.z, COL.stoneL, rr); S.box(0.12, 2.4, 0.12, p.x + Math.cos(ry) * 0.6, p.y + 1.9, p.z - Math.sin(ry) * 0.6, COL.stone, rr);
      S.box(1.2, 0.08, 0.6, p.x, p.y + 0.62, p.z, COL.moss, { ...rr, l: L.plain, jit: 0.1 });
      break;
    }
    case 'planter': {                                                                  // stone trough with a bush and flowers
      S.box(2.0, 0.6, 1.0, p.x, p.y + 0.3, p.z, COL.stone, { l: L.mason, r: [0, ry, 0] }); S.box(1.8, 0.1, 0.8, p.x, p.y + 0.62, p.z, COL.earthD, { r: [0, ry, 0] });
      S.merge(T.bush[0], { p: [p.x - Math.cos(ry) * 0.45, p.y + 0.55, p.z + Math.sin(ry) * 0.45], s: 1.1 });
      S.merge(T.bush[1], { p: [p.x + Math.cos(ry) * 0.5, p.y + 0.55, p.z - Math.sin(ry) * 0.5], s: 0.9 });
      for (let k = 0; k < 4; k++) S.box(0.12, 0.1, 0.12, p.x + (rng() - 0.5) * 1.4, p.y + 0.95 + rng() * 0.2, p.z + (rng() - 0.5) * 0.6, [COL.flowerR, COL.flowerY, COL.flowerW][k % 3], { emis: 0.012 });
      break;
    }
    case 'tuft': {
      // clumps, not ticks: only where a low-frequency mask allows (patches), 3–5 short tufts close together, in the
      // light grass tones (the tips catch the sun), so they read as grass texture rather than scattered dark marks
      if (vnoise(p.x * 0.16, p.z * 0.16, 83) < 0.56 || rng() < 0.3) break;
      const nC = 3 + Math.floor(rng() * 3), base = mulC(mixC(COL.gC, COL.grassL, 0.3 + 0.5 * rng()), 1.08);   // lighter than the ground
      for (let t = 0; t < nC; t++) {
        const ox = p.x + (rng() - 0.5) * 0.55, oz = p.z + (rng() - 0.5) * 0.55, c = mulC(base, 0.92 + 0.16 * rng()), h = (0.2 + 0.12 * rng()) * p.s, w = 0.08 * p.s;
        for (let k = 0; k < 3; k++) {
          const ang = p.rot + t * 1.3 + k * 2.1, dx = Math.cos(ang) * w, dz = Math.sin(ang) * w, lean = 0.07;
          const A = [ox - dx, p.y - 0.02, oz - dz], B = [ox + dx, p.y - 0.02, oz + dz], Cc = [ox + Math.sin(ang) * lean, p.y + h, oz - Math.cos(ang) * lean];
          S.tri(A, B, Cc, c, L.plain, 0.95, { sway: 0.6 }); S.tri(A, Cc, B, c, L.plain, 0.95, { sway: 0.6 });
        }
      }
      break;
    }
    case 'flower': {
      const cols = [COL.flowerY, COL.flowerW, COL.flowerP, COL.flowerB, COL.flowerR], c = cols[p.hue % 5];
      for (let k = 0; k < 3; k++) {
        const ox = (rng() - 0.5) * 0.5, oz = (rng() - 0.5) * 0.5, h = (0.25 + rng() * 0.2) * p.s;
        S.box(0.025, h, 0.025, p.x + ox, p.y + h / 2, p.z + oz, COL.grassD, { sway: 0.5, jit: 0 });
        S.box(0.11, 0.08, 0.11, p.x + ox, p.y + h, p.z + oz, c, { sway: 0.6, jit: 0.08, emis: 0.012 });
      }
      break;
    }
    default: break;
  }
}

function drawBridge(S, W) {
  const br = W.bridge, a0 = br.a0, a1 = br.a1, deck = (a) => 0.32 + 0.28 * Math.sin(clamp((a - a0) / (a1 - a0), 0, 1) * PI);
  for (let a = a0; a < a1 - 0.01; a += 0.5) {
    const y = deck(a + 0.25), [x, z] = toW(a + 0.25, 0);
    S.box(3.6, 0.14, 0.46, x, y - 0.07, z, mixC(COL.wood, COL.woodL, ((a * 2) | 0) % 3 / 3), { l: L.wood, r: [0, PI / 4, 0] });
  }
  // beams and posts with rails
  for (const b of [br.b0 - 0.08, br.b1 + 0.08]) {
    for (let a = a0; a <= a1 + 0.01; a += (a1 - a0) / 5) {
      const y = deck(a), [x, z] = toW(a, b); S.box(0.16, 1.2, 0.16, x, y + 0.35, z, COL.woodD, { l: L.wood });
      const yb = STREAM.water - 0.6; if (Math.abs(a - STREAM.a) < STREAM.half) S.box(0.2, y - yb, 0.2, x, (y + yb) / 2, z, COL.woodD, { l: L.wood });
    }
    let prev = null;
    for (let a = a0; a <= a1 + 0.01; a += (a1 - a0) / 10) { const y = deck(a), [x, z] = toW(a, b), q = [x, y + 0.9, z]; if (prev) S.seg(prev, q, 0.06, 0.06, COL.woodL, { l: L.wood, n: 4 }); prev = q; }
  }
  // stream rocks
  const rng = mulberry32(5);
  // rocks sitting on both waterlines (the bank line is found by stepping out from the middle): the edge is broken by
  // stones, not one cut
  for (let k = 0; k < 30; k++) {
    const side = k & 1 ? 1 : -1, b = -14 + rng() * 37; if (Math.abs(b) < 3.2) continue;
    let a = STREAM.a; while (Math.abs(a - STREAM.a) < 7 && W.terrainAB(a, b) < STREAM.water + 0.05) a += side * 0.15;
    const [x, z] = toW(a - side * 0.2, b), r0 = 0.2 + rng() * 0.35; S.rock(r0, x, STREAM.water + r0 * 0.15, z, mixC(COL.stoneD, COL.stone, rng()), { sq: 0.75 });
  }
  for (let k = 0; k < 18; k++) { const a = STREAM.a + (rng() - 0.5) * STREAM.half * 1.8, b = (rng() - 0.5) * 44; if (Math.abs(b) < 2.4) continue; const [x, z] = toW(a, b); S.rock(0.25 + rng() * 0.45, x, STREAM.water - 0.1, z, mixC(COL.stoneD, COL.stone, rng()), {}); }
}

function drawLandmark(S, lm, W, T) {
  const at = (lx, ly, lz) => { const c = Math.cos(lm.rot), s = Math.sin(lm.rot); return [lm.x + lx * c + lz * s, lm.y + ly, lm.z - lx * s + lz * c]; };
  const box = (w, h, d, lx, ly, lz, col, o = {}) => { const p = at(lx, ly, lz); o.r = [o.r ? o.r[0] : 0, lm.rot + (o.r ? o.r[1] : 0), o.r ? o.r[2] : 0]; S.box(w, h, d, p[0], p[1], p[2], col, o); };
  const rng = mulberry32(11), r0 = rng;
  if (lm.type === 'valleyGate') {
    // timber gate: two posts, crossbeam with a small roof, banners in the cloak red
    for (const sx of [-1, 1]) { box(0.7, 4.2, 0.7, sx * 3.6, 2.1, 0, COL.woodD, { l: L.wood }); box(1.0, 0.5, 1.0, sx * 3.6, 0.25, 0, COL.stoneD, { l: L.mason }); box(0.5, 1.6, 0.06, sx * 3.6, 2.7, 0.4, COL.red, { l: L.cloth, sway: 0.12 }); }
    box(8.4, 0.45, 0.6, 0, 4.0, 0, COL.wood, { l: L.wood }); box(9.2, 0.25, 1.4, 0, 4.4, 0, COL.roof, { l: L.slate });
    box(1.2, 0.5, 0.1, 0, 3.55, 0.33, COL.gold, { l: L.metal, rough: 0.4 });
  } else if (lm.type === 'tower') {
    // ruined watchtower: block courses on four walls; the top is broken off along a diagonal (high corner ~7.6 u, low
    // corner ~3 u) with ragged steps, a few missing crenels on what is left, holes in the walls, rubble core and spill
    // Round 3: the break runs down toward the camera (front-right corner ~2.4 u, back-left ~7.9 u), so the default view
    // looks over the fallen corner into the tower: a broken first floor (beams, missing planks, one hanging), rubble heaps
    // inside and a spill of blocks out of the collapsed corner.
    const TS = mixC(COL.stone, COL.clA, 0.45), TSD = mixC(COL.stoneD, COL.clB, 0.45), n = 5, bs = 4.4 / n, cut = (lx, lz) => 2.3 + 5.6 * (4.4 - lx - lz) / 8.8 + (rng() - 0.5) * 0.9;
    box(3.4, 0.6, 3.4, 0, 0.3, 0, TSD, { l: L.mason });                                  // rubble bed inside
    for (let k = 0; k < 9; k++) S.rock(0.3 + rng() * 0.45, ...at(rng() * 1.6 - 0.4, 0.7 + rng() * 0.5, rng() * 1.6 - 0.4), mixC(TS, TSD, rng()), { l: L.mason });
    for (let k = 0; k < 8; k++) {                                                                  // first floor: back half intact, front edge ragged
      const lz = -1.55 + k * 0.42, reach = 1.6 - Math.max(0, lz + 0.2) * 1.6 - rng() * 0.8;
      if (reach < -1.2 || (k > 2 && rng() < 0.3)) continue;
      const x0 = -1.65, x1 = Math.min(1.65, reach);
      box(x1 - x0, 0.14, 0.38, (x0 + x1) / 2, 3.2, lz, mixC(COL.wood, COL.woodL, rng() * 0.6), { l: L.wood });
    }
    for (const lx of [-1.0, 0.4]) box(0.24, 0.26, 3.4, lx, 3.02, 0, COL.woodD, { l: L.wood });   // joists
    box(0.36, 0.12, 1.9, 0.9, 2.45, 0.9, COL.woodL, { l: L.wood, r: [0.9, 0.2, 0.3] });          // plank hanging down
    box(0.3, 0.2, 2.4, 1.1, 0.75, 1.2, COL.woodD, { l: L.wood, r: [0.25, 0.6, 0.1] });           // fallen beam
    for (let k = 0; k < 10; k++) {
      const y = k * 0.8 + 0.4;
      for (let side = 0; side < 4; side++) for (let m = 0; m < n; m++) {
        const t = -2.2 + bs * (m + 0.5), lx = side === 0 || side === 2 ? t : (side === 1 ? 1.85 : -1.85), lz = side === 1 || side === 3 ? t : (side === 0 ? -1.85 : 1.85);
        if (y + 0.4 > cut(lx, lz)) {                                                                // above the break; top course gets crenels
          continue;
        }
        if (side === 0 && m === 2 && k < 3) continue;                                               // doorway
        if (k > 1 && k < 7 && rng() < 0.07) continue;                                               // holes
        // r3b: blocks overlap (no sub-texel seams letting the lit floor and banner leak through) and lean warm so the
        // shaded walls go grey-violet, not saturated blue
        const w = side === 0 || side === 2 ? bs * 1.02 : 0.72, d = side === 0 || side === 2 ? 0.72 : bs * 1.02;
        box(w, 0.81, d, lx, y, lz, mixC(mixC(COL.stone, COL.clA, 0.45), COL.stoneL, rng() * 0.5 + (k % 2) * 0.1), { l: L.mason, jit: 0.02 });
        if (y + 1.2 > cut(lx, lz) + 0.45 && m % 2 === 0 && rng() < 0.55) box(w * 0.8, 0.6, d * 0.8, lx, y + 0.7, lz, COL.stoneL, { l: L.mason });
      }
    }
    box(1.0, 2.0, 0.2, 0, 1.0, -1.6, COL.black, { jit: 0 });
    // spill: fallen blocks tumbled on the low side and loose stones round the base
    for (let k = 0; k < 14; k++) { const ang = r0() * 1.7 - 0.1, rr = 2.5 + r0() * 2.3; box(0.8, 0.55, 0.7, Math.cos(ang) * rr, 0.25, Math.sin(ang) * rr, mixC(TS, TSD, r0()), { l: L.mason, r: [r0() * 0.6, r0() * 3, r0() * 0.5] }); }
    for (let k = 0; k < 12; k++) S.rock(0.2 + rng() * 0.4, ...at((rng() - 0.5) * 8, 0.12, (rng() - 0.5) * 8), mixC(TS, TSD, rng()), { l: L.mason });
    box(0.4, 1.5, 0.05, 1.2, 4.0, -2.25, COL.red, { l: L.cloth, sway: 0.15 });
  } else if (lm.type === 'terraceWall') {
    // retaining wall between switchback legs: courses of stone from the low leg up to the high one
    const n = Math.round((lm.b1 - lm.b0) / 0.9);
    for (let k = 0; k < n; k++) {
      const b = lm.b0 + (k + 0.5) * (lm.b1 - lm.b0) / n, [x, z] = toW(lm.a, b);
      for (let y = lm.y0; y < lm.y1; y += 0.5) S.box(0.92, 0.5, 0.9, x, y + 0.25, z, mixC(COL.stone, COL.stoneD, rng() * 0.7), { l: L.mason, r: [0, PI / 4, 0], jit: 0.06 });
    }
  } else if (lm.type === 'templeGate') {
    // stone arch with a tiled roof and two hanging lanterns (goal)
    for (const sx of [-1, 1]) { box(1.4, 5.0, 1.4, sx * 3.4, 2.5, 0, COL.stone, { l: L.mason }); box(1.7, 0.4, 1.7, sx * 3.4, 0.2, 0, COL.stoneD, { l: L.mason }); box(1.6, 0.3, 1.6, sx * 3.4, 5.1, 0, COL.stoneL, { l: L.mason }); }
    for (let k = 0; k < 9; k++) { const ang = PI * (k + 0.5) / 9, x = -Math.cos(ang) * 3.4, y = 4.9 + Math.sin(ang) * 1.3; box(1.05, 0.75, 1.3, x, y, 0, mixC(COL.stone, COL.stoneL, k / 9), { l: L.mason, r: [0, 0, -(ang - PI / 2)] }); }
    box(9.6, 0.35, 2.6, 0, 6.6, 0, COL.roofD, { l: L.slate }); box(8.4, 0.5, 2.0, 0, 6.95, 0, COL.roof, { l: L.slate }); box(9.8, 0.18, 0.3, 0, 6.4, 1.3, COL.redD, { l: L.wood });
    for (const sx of [-1, 1]) { box(0.06, 0.9, 0.06, sx * 2.9, 4.4, 0.75, COL.rope, {}); box(0.5, 0.7, 0.5, sx * 2.9, 3.85, 0.75, COL.lantern, { emis: 0.6, jit: 0 }); box(0.6, 0.12, 0.6, sx * 2.9, 4.25, 0.75, COL.redD, {}); }
    box(1.8, 0.6, 0.12, 0, 5.5, 0.7, COL.gold, { l: L.metal, rough: 0.4 });
  } else if (lm.type === 'temple') {
    // hall behind the gate: stepped plinth, red posts, tiled hip roof
    box(17, 0.8, 7.6, 0, 0.4, 0, COL.stoneD, { l: L.mason }); box(16, 0.35, 6.8, 0, 0.95, 0, COL.stone, { l: L.mason });
    for (let k = 0; k < 6; k++) box(0.55, 3.2, 0.55, -6.6 + k * 2.64, 2.7, 2.8, COL.red, { l: L.wood });
    box(15, 3.2, 5.2, 0, 2.7, -0.4, COL.cloth, { l: L.plain }); box(2.6, 2.3, 0.1, 0, 2.3, 2.25, COL.woodD, { l: L.wood });
    for (const sx of [-1, 1]) { box(0.05, 0.6, 0.05, sx * 3.3, 4.0, 3.7, COL.rope, {}); box(0.48, 0.62, 0.48, sx * 3.3, 3.45, 3.7, COL.lantern, { emis: 0.6, jit: 0 }); box(0.58, 0.1, 0.58, sx * 3.3, 3.8, 3.7, COL.redD, {}); }   // porch lanterns (world.js lights them)
    box(18.5, 0.45, 8.6, 0, 4.5, 0, COL.roofD, { l: L.slate }); box(16, 0.8, 7.0, 0, 5.05, 0, COL.roof, { l: L.slate }); box(11.5, 0.8, 4.6, 0, 5.75, 0, COL.roof, { l: L.slate }); box(9, 0.35, 0.45, 0, 6.3, 0, COL.gold, { l: L.metal, rough: 0.4 });
  }
}
