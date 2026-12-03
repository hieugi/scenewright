// Scatters content for one 64 × 64 m ground chunk: pure function of (seed, chunk). No Three.js dependency (reused in Node to check the corridor).
// Order: "gate" trees by the corridor → jittered-grid trees → big meadow trees → bushes, saplings, fallen logs, stumps, rocks → ferns, grass, flowers.
// Each kind has its own random stream (hashI(kind, chunk)), so adding a new kind does not reshuffle trees elsewhere.
import { mulberry32, hashI, rand01, vnoise2, fbm2, clamp, mix, smoothstep, TAU } from './core.js';
import { CHUNK, CORRIDOR, SHADOW_DIR, SUN_EL, pathPolyline, distToPolyline } from './flight.js';

export const ATLAS_RES = 128;          // texels per chunk (0.5 m / texel)
export const GRID = 65;                // 1 m ground grid
const TAN_EL = Math.tan(SUN_EL);

function forestBase(F, x, z) { return 0.72 + 0.28 * smoothstep(-0.35, 0.3, fbm2(x / 85, z / 85, 2, F.seed + 77)); } // round 3: denser forest

// trees of a chunk (cached): straight pines, gate trees by the corridor, big broad-crowned trees in meadows
export function chunkTrees(F, cx, cz, cache) {
  const key = cx + ',' + cz;
  if (cache && cache.has(key)) { const v = cache.get(key); cache.delete(key); cache.set(key, v); return v; }
  const x0 = cx * CHUNK, z0 = cz * CHUNK, x1 = x0 + CHUNK, z1 = z0 + CHUNK;
  const evs = F.eventsNear(x0 - 40, x1 + 40, []);
  const poly = pathPolyline(F, x0 - 14, x1 + 14);
  const trees = [];
  // deer and small-bird lanes: no trunks placed on them (creatures never pass through trees)
  const sL0 = Math.max(0, F.sOfX(x0 - 60) - 80), sL1 = F.sOfX(x1 + 60) + 60;
  const lanes = []; for (const c of F.creaturesNear(sL0, sL1, [])) { if (c.lanes) lanes.push(...c.lanes); else lanes.push(c.lane); if (c.sight) lanes.push(c.sight); }
  const inLane = (x, z, r, deerOnly) => { for (const L of lanes) { if (deerOnly && L.y !== undefined) continue; if (L.y === undefined && (x - L.x0) ** 2 + (z - L.z0) ** 2 < (4.5 + r) ** 2) return true; /* clearing around where the deer stands */ const px = x - L.x0, pz = z - L.z0; let u = px * L.dx + pz * L.dz; u = u < 0 ? 0 : u > L.len ? L.len : u; const ex = px - L.dx * u, ez = pz - L.dz * u; if (ex * ex + ez * ez < (L.rad + r) ** 2) return true; } return false; };
  // shrine sites (torii, stone lanterns, standing stones): tree exclusion zone
  const keep = []; for (const sh of F.shrinesNear(sL0, sL1, [])) keep.push(...F.shrineParts(sh).keepOut);
  const inShrine = (x, z, r) => { for (const [kx, kz, kr] of keep) if ((x - kx) ** 2 + (z - kz) ** 2 < (kr + r) ** 2) return true; return false; };
  const okCorr = (x, z, r) => distToPolyline(poly, x, z) >= r + CORRIDOR && !inLane(x, z, r, false) && !inShrine(x, z, r);
  // flight-path height around the chunk (2 m samples) ⇒ fork / crown of trees near the path is raised to stay ≥ 2 m from the path vertically too
  const pyS = []; { const a = Math.max(0, F.sOfX(x0 - 24) - 12), b = F.sOfX(x1 + 24) + 12, q2 = [0, 0]; for (let s = a; s <= b; s += 2) { F.pathXZ(s, q2); pyS.push(q2[0], q2[1], F.pathY(s)); } }
  const pathYmax = (x, z, R) => { let m = -1e9; for (let i = 0; i < pyS.length; i += 3) if ((pyS[i] - x) ** 2 + (pyS[i + 1] - z) ** 2 < R * R) m = Math.max(m, pyS[i + 2]); return m; };
  // 1) gate trees: every ~15 m along the flight path, one trunk standing right at the corridor edge (clearly "threading through")
  const sA = Math.max(0, F.sOfX(x0 - 8)), sB = F.sOfX(x1 + 8), q = [0, 0];
  const gates = [];
  // round 3: big old trees right at the corridor edge (~one every 24 m) ⇒ flared base, roots, moss clearly visible when flying past
  for (let j = Math.floor(sA / 24); j <= Math.ceil(sB / 24); j++) {
    const r = mulberry32(hashI(51, j, 0, F.seed));
    if (r() > 0.72) continue;
    const s = j * 24 + r() * 10;
    if (F.openness(s) > 0.08) continue;
    F.pathXZ(s, q); const hd = F.heading(s), side = r() < 0.5 ? -1 : 1;
    const tr = 0.65 + 0.5 * r(), lat = tr + CORRIDOR + 0.3 + 1.4 * r();
    const x = q[0] - Math.sin(hd) * lat * side, z = q[1] + Math.cos(hd) * lat * side;
    if (x < x0 - 3 || x >= x1 + 3 || z < z0 - 3 || z >= z1 + 3) continue;
    gates.push({ x, z, r: tr, j, rr: r() });
  }
  for (const g of gates) {
    if (g.x < x0 || g.x >= x1 || g.z < z0 || g.z >= z1) continue;
    if (!okCorr(g.x, g.z, g.r)) continue;
    if (F.water(g.x, g.z, evs) || F.openField(g.x, g.z, evs) > 0.35) continue;
    trees.push(oak(F, g.x, g.z, g.r, mulberry32(hashI(52, g.j, 0, F.seed)), evs, true, pathYmax));
  }
  // 2) 6.4 m jittered grid (offset per chunk), kept by forest density + mid-frequency noise ⇒ trees in clusters, with gaps, not like a plantation
  const cell = 6.4, n = Math.ceil(CHUNK / cell);
  for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) {
    const r = mulberry32(hashI(53, cx * 16 + i, cz * 16 + k, F.seed));
    const x = x0 + (i + r()) * cell, z = z0 + (k + r()) * cell;
    if (x >= x1 || z >= z1) continue;
    const open = F.openField(x, z, evs), dens = forestBase(F, x, z) * (1 - open) * (0.55 + 0.6 * smoothstep(-0.35, 0.25, vnoise2(x / 23, z / 23, F.seed + 57)));
    if (r() > dens * 0.78) continue;
    const rv = r(), tr = 0.16 + 0.3 * rv + 0.6 * rv * rv * rv; // slender saplings, medium trees, a few thick-trunked old trees (fewer trees, bigger)
    if (!okCorr(x, z, tr)) continue;
    let clash = false; for (const g of gates) if ((g.x - x) ** 2 + (g.z - z) ** 2 < 4.5 * 4.5) { clash = true; break; }
    if (clash) continue;
    if (F.water(x, z, evs)) continue;
    trees.push(oak(F, x, z, tr, r, evs, false, pathYmax));
  }
  // 3) big broad-crowned trees standing alone in meadows (part of the meadow event)
  for (const e of evs) if (e.type === 'meadow') {
    const r = mulberry32(e.flowerSeed ^ 0x5bd1e995), nT = 3 + Math.floor(r() * 4);
    const ep = pathPolyline(F, e.xMin, e.xMax, 2.5);
    for (let i = 0; i < nT * 3 && i < 24; i++) {
      const ang = TAU * r(), rad = Math.sqrt(r()) * 0.8;
      const lx = Math.cos(ang) * rad * e.a, lz = Math.sin(ang) * rad * e.b, c = Math.cos(e.rot), s = Math.sin(e.rot);
      const x = e.x + lx * c - lz * s, z = e.z + lx * s + lz * c;
      const cr = 4.5 + 2.5 * r(), sc = cr / 4.9, h = 10.6 * sc, tr = 0.5 * sc;
      const rk = r();
      if (x < x0 || x >= x1 || z < z0 || z >= z1) continue;
      if (distToPolyline(ep, x, z) < cr + 3.5 || inLane(x, z, cr, false)) continue;
      if (F.water(x, z, evs)) continue;
      trees.push({ kind: 'broad', x, z, y: F.ground(x, z, evs) - 0.2, r: tr, h, sc, crownR: cr, crownBase: 4.1 * sc, rot: TAU * rk, tint: rk });
    }
  }
  // 4) broadleaf trees at the forest edge (where forest thins into meadow, along banks) and scattered in the forest; the crown never touches the flight path
  { const cell = 9, m = Math.ceil(CHUNK / cell);
    for (let i = 0; i < m; i++) for (let k = 0; k < m; k++) {
      const r = mulberry32(hashI(54, cx * 16 + i, cz * 16 + k, F.seed));
      const x = x0 + (i + r()) * cell, z = z0 + (k + r()) * cell; if (x >= x1 || z >= z1) continue;
      const open = F.openField(x, z, evs), edge = smoothstep(0.08, 0.3, open) * (1 - smoothstep(0.55, 0.8, open));
      if (r() > 0.4 * edge + 0.025) continue;
      const cr = 2.6 + 2.2 * r(), sc = cr / 4.9, hs = 0.9 + 0.35 * r(), rk = r();
      if (distToPolyline(poly, x, z) < cr + 2.8 || inLane(x, z, cr, false) || inShrine(x, z, cr) || F.water(x, z, evs)) continue;
      let clash = false; for (const t of trees) if ((t.x - x) ** 2 + (t.z - z) ** 2 < (cr * 0.8 + t.r) ** 2) { clash = true; break; }
      if (clash) continue;
      trees.push({ kind: 'broad', x, z, y: F.ground(x, z, evs) - 0.2, r: 0.5 * sc, h: 10.6 * sc * hs, sc, hs, crownR: cr, crownBase: 4.1 * sc * hs, rot: TAU * rk, tint: rk, edge: true });
    } }
  const out = { trees, gates: gates.length, inLane, inShrine };
  if (cache) { cache.set(key, out); if (cache.size > 90) cache.delete(cache.keys().next().value); }
  return out;
}
// old broadleaf tree (SCENE-BRIEF 8.7): curved trunk, flared base, surface roots, horizontal branches from the fork, crown of painted leaf clumps.
// Corridor: the crown is a cylinder of radius crownR (+ 0.9 m for trunk curvature, wind sway) from the fork to the top; if the flight path passes under the crown
// the fork is raised to ≥ flight path + 2.3 m (trees by the path form a high arch), and the tree grows taller accordingly.
function oak(F, x, z, tr, r, evs, gate, pathYmax) {
  const y = F.ground(x, z, evs) - 0.15, young = tr < 0.3;
  // varied sizes: saplings short with small crowns, old trees tall with wide crowns; low crowns (fork at 22–36 % of height) unless near the flight path
  let h = young ? 10 + 5 * r() : 16 + 9 * r(), crownR = young ? 2.6 + 1.2 * r() : Math.min(7.2, 4.0 + 2.4 * r() + 2.5 * tr), fork = h * (0.22 + 0.14 * r());
  const rot = TAU * r(), tint = r(), leanR = r(), variant = Math.floor(r() * 8);
  const py = pathYmax(x, z, crownR + 0.9 + 2.4 + 2.0); // 2 m margin for trunk lean (≤ 0.1 rad × 22 m)
  if (py > -1e8) fork = Math.max(fork, py + 2.3 - y);
  h = Math.max(h, fork / 0.55);
  // trunk lean (trees far from the path lean more): crown top offset ≤ h·0.1; trees near the path keep ≤ 0.02 rad
  const lean = (leanR - 0.5) * (py > -1e8 ? 0.04 : 0.2);
  return { kind: 'oak', gate, x, z, y, r: tr, h, fork, crownR, crownBase: fork, bare: fork / h, rot, tint, lean, variant };
}

// understory, props and ground of a chunk
export function chunkContent(F, cx, cz, treeCache, q = 1) { const g = chunkContentGen(F, cx, cz, treeCache, q); let r; do r = g.next(); while (!r.done); return r.value; }
// staged version (generator): world.js runs a little each frame within a time budget, without frame hitches
export function* chunkContentGen(F, cx, cz, treeCache, q = 1) {
  const x0 = cx * CHUNK, z0 = cz * CHUNK, x1 = x0 + CHUNK, z1 = z0 + CHUNK;
  const evs = F.eventsNear(x0 - 40, x1 + 40, []), one = [null];
  const T = chunkTrees(F, cx, cz, treeCache);
  const trees = T.trees;
  const poly = pathPolyline(F, x0 - 6, x1 + 6, 2);
  // understory clearance (round 3): bushes, ferns, grass, flowers may come within 0.4 m of the flight path (brushing the frame edge) but never
  // pierce the bug / camera. Object model: upright cylinder (x, z, radius, top); flight path: 1 m samples with height.
  // 0.5 m samples coincide with pathY nodes (pathY is a polyline through 0.5 m nodes; 1 m samples miss dips)
  const ug = []; { const a = Math.max(0, Math.floor((F.sOfX(x0 - 8) - 4) * 2) / 2), b = F.sOfX(x1 + 8) + 4, q3 = [0, 0]; for (let s = a; s <= b; s += 0.5) { F.pathXZ(s, q3); ug.push(q3[0], q3[1], F.pathY(s)); } }
  const ugCells = new Set(); for (let i = 0; i < ug.length; i += 3) { const gx = Math.floor(ug[i] / 4), gz = Math.floor(ug[i + 1] / 4); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) ugCells.add((gx + a) * 100003 + gz + b); }
  // only objects in the 4 m cells next to the flight path need checking (beyond ~4 m they are surely > 0.4 m away)
  // + 6 cm margin: the bug sways ±4 mm, the camera is offset ±1.1 cm sideways and 2.4 cm higher, the path is straight between 1 m samples
  const ugOK = (x, z, rr, top) => !ugCells.has(Math.floor(x / 4) * 100003 + Math.floor(z / 4)) || ugClear(ug, x, z, rr, F.ground(x, z, evs) + top) >= UG_CLEAR + 0.06;
  // tree trunks in this chunk and adjacent chunks (to avoid overlaps and for shadows)
  yield 'trees';
  const near = [];
  for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) { const had = treeCache && treeCache.has((cx + i) + ',' + (cz + k)); for (const t of chunkTrees(F, cx + i, cz + k, treeCache).trees) near.push(t); if (!had) yield 'nbr'; }
  const HB = 8, hb = new Map(); // 8 m hash grid for trunks
  for (const t of near) { const k = Math.floor(t.x / HB) * 100003 + Math.floor(t.z / HB); let a = hb.get(k); if (!a) hb.set(k, a = []); a.push(t); }
  const lane = T.inLane;
  const hitTrunk = (x, z, rr) => {
    if (lane(x, z, rr, true) || T.inShrine(x, z, rr)) return true;
    const gx = Math.floor(x / HB), gz = Math.floor(z / HB);
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) { const a = hb.get((gx + i) * 100003 + gz + k); if (!a) continue;
      for (const t of a) { const dx = t.x - x, dz = t.z - z, R = t.r + rr; if (dx * dx + dz * dz < R * R) return true; } }
    return false;
  };

  // ---- light atlas: R = sun visibility (dapples through the canopy × long trunk shadows), G = canopy cover, B = "meadow" amount
  const A = ATLAS_RES, tex = new Uint8Array(A * A * 4), cover = new Float32Array(A * A), sun = new Float32Array(A * A);
  const sdx = SHADOW_DIR[0], sdz = SHADOW_DIR[1];
  // canopy cover computed on a coarse 4 m grid then interpolated (changes slowly), dapples computed per texel
  const CG = 17, cg = new Float32Array(CG * CG);
  for (let j = 0; j < CG; j++) for (let i = 0; i < CG; i++) { const x = x0 + i * 4, z = z0 + j * 4; cg[j * CG + i] = forestBase(F, x, z) * (1 - F.openField(x, z, evs)); }
  const tx = CHUNK / A;
  for (let j = 0; j < A; j++) { if (j && j % 32 === 0) yield 'dap'; for (let i = 0; i < A; i++) {
    const x = x0 + (i + 0.5) * tx, z = z0 + (j + 0.5) * tx;
    const gu = (i + 0.5) * tx / 4, gv = (j + 0.5) * tx / 4, gi = Math.min(CG - 2, Math.floor(gu)), gj = Math.min(CG - 2, Math.floor(gv)), fu = gu - gi, fv = gv - gj;
    const cv = mix(mix(cg[gj * CG + gi], cg[gj * CG + gi + 1], fu), mix(cg[(gj + 1) * CG + gi], cg[(gj + 1) * CG + gi + 1], fu), fv);
    // dapples through canopy gaps: noise stretched along the sun direction (a low sun casts long streaks through gaps)
    const u = (x * sdx + z * sdz), v = (-x * sdz + z * sdx);
    const n = fbm2(u / 22, v / 12, 2, F.seed + 91) + 0.15 * vnoise2(u / 9, v / 6, F.seed + 93); // large sun streaks through canopy gaps
    const dap = smoothstep(0.0, 0.22, n); // closed broadleaf canopy: few, compact dapples (~1/4 of the area under full canopy)
    sun[j * A + i] = mix(1, 0.06 + 0.94 * dap, clamp(cv * 1.45, 0, 1)); // round 3: closed canopy ⇒ forest floor mostly in shade, sun in streaks
    cover[j * A + i] = cv;
  } }
  yield 'dapple';
  // trunk shadows: long strips cast away from the sun, edges fading toward the end. Walk along the strip (half-texel steps), take the max over trees.
  const shAcc = new Float32Array(A * A); let nT = 0;
  for (const t of near) {
    if (++nT % 60 === 0) yield 'sh';
    const bareH = t.kind === 'oak' ? t.fork : t.crownBase;
    const L = Math.min(bareH / TAN_EL, 46);
    const ex = t.x + sdx * L, ez = t.z + sdz * L, pad = t.kind === 'oak' ? 1.6 : t.crownR * 2.8;
    if (Math.max(t.x, ex) + pad < x0 || Math.min(t.x, ex) - pad > x1 || Math.max(t.z, ez) + pad < z0 || Math.min(t.z, ez) - pad > z1) continue;
    // per texel row: the x range with |d| < W0 and -0.25 < a < L is solved analytically (a, d linear in x) ⇒ only texels inside the strip are visited,
    // values computed exactly per texel ⇒ smooth shadow edges, no aliasing
    const W0 = t.r + 0.95;
    const inter = (lo, hi, c0, c1, I) => { if (Math.abs(c1) < 1e-9) { if (c0 < lo || c0 > hi) I[0] = 1, I[1] = 0; return; } let u = (lo - c0) / c1, v = (hi - c0) / c1; if (u > v) { const w = u; u = v; v = w; } I[0] = Math.max(I[0], u); I[1] = Math.min(I[1], v); };
    const I = [0, 0];
    const zA = Math.min(t.z, t.z + sdz * L) - W0, zB = Math.max(t.z, t.z + sdz * L) + W0;
    const j0 = Math.max(0, Math.floor((zA - z0) / tx)), j1 = Math.min(A - 1, Math.ceil((zB - z0) / tx));
    for (let j = j0; j <= j1; j++) {
      const qz = z0 + (j + 0.5) * tx - t.z;
      I[0] = -1e9; I[1] = 1e9;
      inter(-W0, W0, qz * sdx, -sdz, I);            // d(x) = -x·sdz + qz·sdx
      inter(-0.25, L, qz * sdz, sdx, I);            // a(x) =  x·sdx + qz·sdz
      if (I[0] > I[1]) continue;
      const i0 = Math.max(0, Math.floor((t.x + I[0] - x0) / tx - 0.5)), i1 = Math.min(A - 1, Math.ceil((t.x + I[1] - x0) / tx - 0.5));
      for (let i = i0; i <= i1; i++) {
        const qx = x0 + (i + 0.5) * tx - t.x;
        const a = qx * sdx + qz * sdz; if (a < -0.25 || a > L) continue;
        const d = Math.abs(-qx * sdz + qz * sdx), k = Math.max(0, a) / L;
        const hw = t.r * (1 - 0.35 * k) + 0.05 + 0.25 * k, soft = 0.45 + 0.9 * k; // round 3: soft, pale shadows (no hard sharp shadows on flat clearings)
        const sh = (1 - smoothstep(hw - soft * 0.5, hw + soft * 0.5, d)) * (1 - smoothstep(0.5, 1, k)) * 0.55, o = j * A + i;
        if (sh > shAcc[o]) shAcc[o] = sh;
      }
    }
    if (t.kind === 'broad') { // big-tree crown shadow: ellipse offset along the sun direction
      const off = (t.crownBase + t.crownR) / TAN_EL * 0.85, cxs = t.x + sdx * off, czs = t.z + sdz * off, R = t.crownR * 3;
      const i0 = Math.max(0, Math.floor((cxs - R - x0) / tx)), i1 = Math.min(A - 1, Math.ceil((cxs + R - x0) / tx));
      const j0 = Math.max(0, Math.floor((czs - R - z0) / tx)), j1 = Math.min(A - 1, Math.ceil((czs + R - z0) / tx));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = x0 + (i + 0.5) * tx - cxs, z = z0 + (j + 0.5) * tx - czs;
        const a = (x * sdx + z * sdz) / (t.crownR * 2.6), d = (-x * sdz + z * sdx) / (t.crownR * 1.05);
        const r2 = a * a + d * d + 0.25 * vnoise2(x / 2.5, z / 2.5, 17); const sh = 0.55 * (1 - smoothstep(0.45, 1.2, r2)); const o = j * A + i; if (sh > shAcc[o]) shAcc[o] = sh;
      }
    }
  }
  for (let o = 0; o < A * A; o++) sun[o] *= 1 - shAcc[o];
  for (let j = 0; j < A; j++) for (let i = 0; i < A; i++) {
    const o = (j * A + i) * 4, x = x0 + (i + 0.5) * (CHUNK / A), z = z0 + (j + 0.5) * (CHUNK / A);
    tex[o] = Math.round(clamp(sun[j * A + i], 0, 1) * 255);
    tex[o + 1] = Math.round(clamp(cover[j * A + i], 0, 1) * 255);
    tex[o + 2] = 0; tex[o + 3] = 255;
  }
  const sunAt = (x, z) => { const i = clamp(Math.floor((x - x0) / CHUNK * A), 0, A - 1), j = clamp(Math.floor((z - z0) / CHUNK * A), 0, A - 1); return sun[j * A + i]; };
  const covAt = (x, z) => { const i = clamp(Math.floor((x - x0) / CHUNK * A), 0, A - 1), j = clamp(Math.floor((z - z0) / CHUNK * A), 0, A - 1); return cover[j * A + i]; };

  yield 'shadows';
  // ---- ground: height, normals, color (brown needles, moss, grass, bank mud, water bed)
  // 2 m ground grid; chunks with a stream or river use 1 m (a narrow 2.4–3.7 m stream bed needs enough vertices)
  let fine = false; for (const e of evs) if (e.type !== 'meadow' && e.xMin < x1 + 4 && e.xMax > x0 - 4) fine = true;
  const G = fine ? GRID : 33, gh = new Float64Array((G + 2) * (G + 2));
  for (let j = -1; j <= G; j++) for (let i = -1; i <= G; i++) gh[(j + 1) * (G + 2) + (i + 1)] = F.ground(x0 + i * (CHUNK / (G - 1)), z0 + j * (CHUNK / (G - 1)), evs);
  const gpos = new Float32Array(G * G * 3), gnor = new Float32Array(G * G * 3), gcol = new Float32Array(G * G * 3), gmat = new Float32Array(G * G * 2);
  const H = (i, j) => gh[(j + 1) * (G + 2) + (i + 1)], sp = CHUNK / (G - 1);
  let yMin = 1e9, yMax = -1e9;
  for (let j = 0; j < G; j++) { if (j && j % 16 === 0) yield 'gr'; for (let i = 0; i < G; i++) {
    const v = j * G + i, x = x0 + i * sp, z = z0 + j * sp, y = H(i, j);
    gpos[v * 3] = i * sp; gpos[v * 3 + 1] = y; gpos[v * 3 + 2] = j * sp;
    yMin = Math.min(yMin, y); yMax = Math.max(yMax, y);
    let nx = H(i - 1, j) - H(i + 1, j), nz = H(i, j - 1) - H(i, j + 1), ny = 2 * sp; const L = Math.hypot(nx, ny, nz);
    gnor[v * 3] = nx / L; gnor[v * 3 + 1] = ny / L; gnor[v * 3 + 2] = nz / L;
    const open = F.openField(x, z, evs), cv = covAt(x, z);
    let meadow = 0, wetD = 99, inW = null;
    for (const e of evs) {
      if (e.type === 'meadow') { one[0] = e; meadow = Math.max(meadow, F.openField(x, z, one)); }
      else if (e.type === 'river' || e.type === 'stream') wetD = Math.min(wetD, F.riverDist(e, x, z) - e.w / 2);
      else if (e.type === 'lake') { const c = Math.cos(e.rot), s = Math.sin(e.rot), dx = x - e.x, dz = z - e.z; const u = (dx * c + dz * s) / e.a, vv = (-dx * s + dz * c) / e.b; wetD = Math.min(wetD, (Math.sqrt(u * u + vv * vv) - 1) * Math.min(e.a, e.b)); }
    }
    inW = F.water(x, z, evs);
    const n1 = fbm2(x / 6, z / 6, 2, F.seed + 61), n2 = vnoise2(x / 2.3, z / 2.3, F.seed + 62);
    // damp broadleaf forest: green-brown leaf litter, moss in patches; sunnier spots get yellow-lime grass
    let r = 0.16 + 0.04 * n2, g = 0.17 + 0.03 * n2, b = 0.09; // dark green-brown leaf litter
    const moss = smoothstep(-0.1, 0.35, n1);
    r = mix(r, 0.15, moss); g = mix(g, 0.3, moss); b = mix(b, 0.1, moss);
    const grassy = clamp(smoothstep(0.55, 0.9, sunAt(x, z)) * 0.3 + (1 - cv) * 0.55, 0, 1);
    r = mix(r, 0.34, grassy); g = mix(g, 0.5, grassy); b = mix(b, 0.1, grassy);
    // fern patches (same function as scattering): far away ferns shrink, the ground color carries the orange-brown / dark green patches ⇒ the mid layer is not lost
    { const fp = forestBase(F, x, z) * (1 - open) * smoothstep(-0.3, 0.15, fbm2(x / 21, z / 21, 2, F.seed + 71));
      const dryN = fbm2(x / 34, z / 34, 2, F.seed + 72) + 0.6 * (sunAt(x, z) - 0.5), dr = smoothstep(0.6, 0.9, dryN), k = 0.62 * fp;
      r = mix(r, mix(0.13, 0.5, dr), k); g = mix(g, mix(0.27, 0.25, dr), k); b = mix(b, mix(0.11, 0.09, dr), k); }
    // meadow: fresh green, yellow blotches
    r = mix(r, 0.40 + 0.06 * n1, meadow); g = mix(g, 0.55 + 0.05 * n2, meadow); b = mix(b, 0.15, meadow);
    // bank: damp mud, sand; underwater: dark bed
    const bank = 1 - smoothstep(0.5, 3.5, wetD);
    r = mix(r, 0.40, bank); g = mix(g, 0.35, bank); b = mix(b, 0.26, bank);
    if (wetD < 0) { const dk = smoothstep(0, -3, wetD); r = mix(r, 0.2, dk); g = mix(g, 0.2, dk); b = mix(b, 0.14, dk); }
    gcol[v * 3] = r; gcol[v * 3 + 1] = g; gcol[v * 3 + 2] = b;
    gmat[v * 2] = 0; gmat[v * 2 + 1] = 0;
  } }

  yield 'ground';
  // ---- props: bushes, saplings, fallen logs, stumps, rocks (merged with the ground in world.js)
  const props = [];
  const clearPath = (x, z, rr) => distToPolyline(poly, x, z) >= rr;
  const grid = (kind, cell, salt, fn) => {
    const m = Math.ceil(CHUNK / cell);
    for (let i = 0; i < m; i++) for (let k = 0; k < m; k++) {
      const r = mulberry32(hashI(salt, cx * 64 + i, cz * 64 + k, F.seed));
      const x = x0 + (i + r()) * cell, z = z0 + (k + r()) * cell; if (x >= x1 || z >= z1) continue;
      fn(x, z, r);
    }
  };
  // dense mid layer (round 3): wild bushes, shrubs, saplings are clumps of painted leaf cards (world.js bushGeometry mesh), covering most of the forest floor;
  // bare ground only on paths, sun streaks. Size: s = horizontal scale, h = height scale (base shape ~1 m tall, radius ~0.6 m)
  const bushes = [];
  const bushAt = (x, z, r, sMin, sMax, hMul) => {
    const s = sMin + (sMax - sMin) * r(), h = s * hMul * (0.85 + 0.3 * r());
    if (hitTrunk(x, z, s * 0.4) || F.water(x, z, evs) || !ugOK(x, z, s * 0.6, h * 1.05)) return;
    bushes.push({ x, z, y: F.ground(x, z, evs) - 0.08, s, h, rot: TAU * r(), tint: r() });
  };
  grid('bush', 2.7 / Math.sqrt(q), 61, (x, z, r) => {
    const open = F.openField(x, z, evs), f = forestBase(F, x, z) * (1 - open), sv = sunAt(x, z);
    const dens = smoothstep(-0.55, 0.1, fbm2(x / 15, z / 15, 2, F.seed + 81)); // in patches, with open paths
    if (r() > (0.85 * f + 0.35 * open * (1 - open) * 4) * dens * (0.75 + 0.4 * sv)) return;
    bushAt(x, z, r, 0.8, 1.9, 1.0);
  });
  grid('cover', 1.7 / Math.sqrt(q), 72, (x, z, r) => { // low ground cover (0.3–0.7 m): dense forest foliage, leaving only paths and sun streaks
    const open = F.openField(x, z, evs), f = forestBase(F, x, z) * (1 - open); if (f < 0.2) return;
    const gap = smoothstep(-0.6, -0.1, fbm2(x / 9, z / 9, 2, F.seed + 85)); if (r() > 0.8 * f * gap) return;
    bushAt(x, z, r, 0.45, 0.85, 0.75);
  });
  grid('shrub', 9, 70, (x, z, r) => { // tall shrubs / saplings (1.5–3.5 m)
    const open = F.openField(x, z, evs), f = forestBase(F, x, z) * (1 - open); if (r() > 0.55 * f + 0.2 * open * (1 - open) * 4) return;
    bushAt(x, z, r, 1.1, 1.8, 1.8);
  });
  grid('log', 19, 63, (x, z, r) => {
    const f = forestBase(F, x, z) * (1 - F.openField(x, z, evs)); if (r() > 0.4 * f) return;
    const len = 3 + 4.5 * r(), rad = 0.18 + 0.16 * r(), ang = TAU * r();
    const ax = Math.cos(ang) * len / 2, az = Math.sin(ang) * len / 2;
    for (let u = -1; u <= 1; u += 0.25) { const px = x + ax * u, pz = z + az * u; if (hitTrunk(px, pz, rad + 0.15) || F.water(px, pz, evs)) return; }
    const ya = F.ground(x - ax, z - az, evs), yb = F.ground(x + ax, z + az, evs);
    props.push({ kind: 'log', x, z, y: Math.min((ya + yb) / 2, F.ground(x, z, evs)) + rad * 0.35, r: rad, len, rot: ang, pitch: Math.atan2(yb - ya, len), tint: r() });
  });
  grid('stump', 15, 64, (x, z, r) => {
    const f = forestBase(F, x, z) * (1 - F.openField(x, z, evs)); if (r() > 0.22 * f) return;
    const rad = 0.25 + 0.2 * r(); if (hitTrunk(x, z, rad + 0.2) || F.water(x, z, evs)) return;
    props.push({ kind: 'stump', x, z, y: F.ground(x, z, evs) - 0.05, r: rad, h: 0.3 + 0.5 * r(), rot: TAU * r(), tint: r() });
  });
  grid('rock', 13, 65, (x, z, r) => {
    if (r() > 0.16) return; const rad = 0.3 + 0.6 * r(); if (hitTrunk(x, z, rad + 0.1) || F.water(x, z, evs)) return;
    props.push({ kind: 'rock', x, z, y: F.ground(x, z, evs) - rad * 0.35, r: rad, h: rad * (0.55 + 0.3 * r()), rot: TAU * r(), tint: r() });
  });
  // pebbles along streams, river-bank rocks
  for (const e of evs) if (e.type === 'stream' || e.type === 'river') {
    const river = e.type === 'river', step = river ? 3.2 : 1.1;
    for (let zz = Math.floor(z0 / step) * step; zz < z1; zz += step) {
      const r = mulberry32(hashI(66, Math.round(zz / step), e.k, F.seed));
      for (let m = 0; m < (river ? 2 : 3); m++) {
        if (r() > (river ? 0.5 : 0.75)) continue;
        const side = r() < 0.5 ? -1 : 1;
        const off = river ? side * (e.w / 2 + (r() - 0.35) * 3.5) : (r() < 0.3 ? (r() - 0.5) * e.w * 0.8 : side * (e.w / 2 + (r() - 0.3) * 1.4));
        const z = zz + r() * step, x = F.riverX(e, z) + off;
        if (x < x0 || x >= x1 || z < z0 || z >= z1) continue;
        const rad = river ? 0.35 + 0.7 * r() : 0.14 + 0.32 * r();
        if (hitTrunk(x, z, rad + 0.05)) continue;
        props.push({ kind: 'rock', x, z, y: Math.max(F.ground(x, z, evs), F.streamLevel(e, z) - 0.35) - rad * 0.3, r: rad, h: rad * (0.5 + 0.3 * r()), rot: TAU * r(), tint: 0.3 + 0.4 * r(), wet: 1 });
      }
    }
  }

  // ---- ferns (green and orange-brown, in patches), grass (sunny spots, meadows, banks), flowers (same-color clumps in meadows)
  const ferns = [], grass = [], flowers = [];
  yield 'props';
  const fcell = 1.2 / Math.sqrt(q);
  grid('fern', fcell, 67, (x, z, r) => {
    const open = F.openField(x, z, evs), f = forestBase(F, x, z) * (1 - open);
    const patch = smoothstep(-0.5, 0.05, fbm2(x / 21, z / 21, 2, F.seed + 71));
    const edge = open * (1 - open) * 3; // meadow edges and banks get some too
    if (r() > (1.0 * f + 0.4 * edge) * patch) return;
    if (F.water(x, z, evs) || hitTrunk(x, z, 0.15)) return;
    const dryN = fbm2(x / 34, z / 34, 2, F.seed + 72) + 0.6 * (sunAt(x, z) - 0.5);
    const dry = smoothstep(0.6, 0.9, dryN); // damp forest: ferns mostly green, only a few dry orange patches
    const fs = 0.95 + 0.7 * r(); if (!ugOK(x, z, 0.9 * fs, 0.8 * fs)) return;
    ferns.push({ x, z, y: F.ground(x, z, evs) - 0.05, s: fs, rot: TAU * r(), dry: clamp(dry + (r() - 0.5) * 0.3, 0, 1), ph: r() });
  });
  // tall ferns along the flight path edges (round 3): brushing close on both sides and the bottom of the frame like the foreground leaves in the reference image; grounded (not
  // floating), the largest still keep ≥ 0.4 m from the bug / camera
  { const q4 = [0, 0];
    for (let s = Math.max(0, F.sOfX(x0) - 2); s < F.sOfX(x1) + 2; s += 1.3) {
      const r = mulberry32(hashI(73, Math.round(s / 1.3), 0, F.seed)); if (r() > 0.7 * (1 - F.openness(s))) continue;
      F.pathXZ(s, q4); const hd = F.heading(s), side = r() < 0.5 ? -1 : 1, lat = 0.55 + 0.7 * r();
      const x = q4[0] - Math.sin(hd) * lat * side, z = q4[1] + Math.cos(hd) * lat * side;
      if (x < x0 || x >= x1 || z < z0 || z >= z1 || F.water(x, z, evs) || hitTrunk(x, z, 0.2)) continue;
      let fs = 2.1; while (fs >= 0.9 && !ugOK(x, z, 0.9 * fs, 0.8 * fs)) fs -= 0.2;
      if (fs < 0.9) continue;
      ferns.push({ x, z, y: F.ground(x, z, evs) - 0.05, s: fs, rot: TAU * r(), dry: 0, ph: r() });
    } }
  yield 'ferns';
  const gcell = 0.95 / Math.sqrt(q);
  grid('grass', gcell, 68, (x, z, r) => {
    const open = F.openField(x, z, evs), sv = sunAt(x, z), cv = covAt(x, z);
    let meadow = 0; for (const e of evs) if (e.type === 'meadow') { one[0] = e; meadow = Math.max(meadow, F.openField(x, z, one)); }
    const w = F.water(x, z, evs); if (w || T.inShrine(x, z, 0.3)) return;
    // forest: grass only in sun streaks (the forest floor is moss, leaf litter); meadow: tall grass grouped into patches winding with noise, not spread evenly like a carpet
    const swath = smoothstep(-0.25, 0.35, fbm2(x / 11, z / 11, 2, F.seed + 83));
    const p = meadow > 0.3 ? 0.25 + 0.75 * swath : 0.05 + 0.55 * smoothstep(0.55, 0.9, sv) * (1 - 0.6 * cv) + 0.5 * open;
    if (r() > p) return;
    const n = 1;
    for (let m = 0; m < n; m++) {
      const xx = x + (m ? (r() - 0.5) * gcell : 0), zz = z + (m ? (r() - 0.5) * gcell : 0);
      const gs = meadow > 0.3 ? 0.6 + 0.9 * swath * (0.7 + 0.6 * r()) : 0.8 + 0.7 * r();
      if (!ugOK(xx, zz, 0.32 * gs, 0.5 * gs * (1 + 0.3 * meadow) + 0.05)) continue;
      grass.push({ x: xx, z: zz, y: F.ground(xx, zz, evs) - 0.03, s: gs, rot: TAU * r(), sun: sv, tint: r(), ph: r(), meadow });
    }
  });
  for (const e of evs) if (e.type === 'meadow') {
    const PAL = 5;
    grid('flower', 4.2, 69 + e.k, (x, z, r) => {
      one[0] = e; const m = F.openField(x, z, one); if (m < 0.35 || r() > 0.5 * m) return;
      if (F.water(x, z, evs)) return;
      // color per clump: one color per clump, nearby clumps often share a color (low-frequency noise)
      const col = Math.floor(clamp((fbm2(x / 30, z / 30, 1, e.flowerSeed) * 0.5 + 0.5) * PAL + (r() - 0.5) * 0.8, 0, PAL - 0.01));
      const nF = 10 + Math.floor(r() * 14), rad = 0.5 + 0.7 * r();
      for (let f = 0; f < nF; f++) {
        const a = TAU * r(), d = Math.sqrt(r()) * rad, fx = x + Math.cos(a) * d, fz = z + Math.sin(a) * d;
        const fsz = 0.75 + 0.5 * r(); if (!ugOK(fx, fz, 0.15, 0.85 * fsz)) continue;
        flowers.push({ x: fx, z: fz, y: F.ground(fx, fz, evs) - 0.02, s: fsz, col, rot: TAU * r(), ph: r(), stage: r() });
      }
    });
  }
  // wildflowers in the forest: small same-color clumps (white, purple, pink, orange lilies) where sun gets through, along paths and streams
  grid('fflower', 8, 75, (x, z, r) => {
    const open = F.openField(x, z, evs); if (open > 0.4) return;
    const sv = sunAt(x, z); if (r() > 0.55 * smoothstep(0.45, 0.85, sv) + 0.06) return;
    if (F.water(x, z, evs) || hitTrunk(x, z, 0.6)) return;
    const col = [0, 2, 3, 4, 0, 2][Math.floor(r() * 6)], nF = 6 + Math.floor(r() * 10), rad = 0.4 + 0.5 * r();
    for (let f = 0; f < nF; f++) { const a = TAU * r(), d = Math.sqrt(r()) * rad, fx = x + Math.cos(a) * d, fz = z + Math.sin(a) * d;
      const fsz = 0.7 + 0.5 * r(); if (!ugOK(fx, fz, 0.15, 0.85 * fsz)) continue;
      flowers.push({ x: fx, z: fz, y: F.ground(fx, fz, evs) - 0.02, s: fsz, col, rot: TAU * r(), ph: r(), stage: r() }); }
  });
  return { cx, cz, x0, z0, trees, near: near.length, atlas: tex, ground: { pos: gpos, nor: gnor, col: gcol, yMin, yMax, G }, props, ferns, grass, flowers, bushes, evs };
}

// ---------- shared clearance (page: __pathClearance, Node: tools/pathstats.mjs)
// tree: min(trunk surface, crown cylinder from the fork / crown base upward, crown radius + 0.9 m margin for trunk curvature and wind sway)
export function treeClearance(tr, p) {
  const h = Math.hypot(tr.x - p[0], tr.z - p[2]); let d = h - tr.r;
  if (tr.kind === 'oak' || tr.kind === 'broad') {
    const Rc = tr.crownR + (tr.kind === 'oak' ? 0.9 * tr.crownR / 6.8 : 0.3), yb = tr.y + tr.crownBase;
    const dh = Math.max(h - Rc, 0), dv = Math.max(yb - p[1], 0);
    d = Math.min(d, dh > 0 || dv > 0 ? Math.hypot(dh, dv) : -Math.min(Rc - h, p[1] - yb));
  }
  return d;
}
// shrine: torii posts (base radius 0.27 m) and the hanging zone under the beam (shimenawa rope, shide paper: lowest at H − 1.9 m)
export function shrineClearance(F, sh, p) {
  const c = Math.cos(sh.hd), s = Math.sin(sh.hd), dx = p[0] - sh.x, dz = p[2] - sh.z, u = dx * c + dz * s, v = -dx * s + dz * c;
  let d = 1e9;
  for (const sd of [-1, 1]) d = Math.min(d, Math.hypot(u, v - sd * sh.half) - 0.27);
  const yb = sh.y + sh.H - 1.9, ea = Math.max(Math.abs(u) - 0.3, 0), eb = Math.max(Math.abs(v) - sh.half, 0), ey = Math.max(yb - p[1], 0);
  d = Math.min(d, ea > 0 || eb > 0 || ey > 0 ? Math.hypot(ea, eb, ey) : 0);
  return d;
}

// 3D distance from the flight path (x, z, y samples joined straight) to an upright-cylinder understory object (radius rr, top measured from the ground ≈ root y)
export const UG_CLEAR = 0.4;
export function ugClear(ug, x, z, rr, topY) {
  let best = 1e9;
  for (let i = 0; i + 5 < ug.length; i += 3) {
    const ax = ug[i], az = ug[i + 1], bx = ug[i + 3], bz = ug[i + 4], dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz;
    let u = L > 0 ? ((x - ax) * dx + (z - az) * dz) / L : 0; u = u < 0 ? 0 : u > 1 ? 1 : u;
    const ex = ax + dx * u - x, ez = az + dz * u - z, dh = Math.max(Math.sqrt(ex * ex + ez * ez) - rr, 0);
    if (dh > best) continue;
    const py = ug[i + 2] + (ug[i + 5] - ug[i + 2]) * u, dv = Math.max(py - topY, 0);
    const d = Math.hypot(dh, dv); if (d < best) best = d;
  }
  return best;
}

