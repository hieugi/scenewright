// Creekside Forge: vegetation (B1 World). SCENE-BRIEF.md §2 (reeds bend in gusts and recoil; forest backdrop of dark
// conifers and alders fading into rain haze), §4 (instanced, ≤ 150k triangles).
// - Reeds: clumps from layout.reeds, strap leaves with a V fold (sedge / reed-mace leaves) plus a few reed-mace stems
//   with brown heads; dry straw leaves mixed in. No stem is planted in the water (reedsOnWater = 0): every stem base is
//   resampled until it sits on the bank (creek.nearest(...).edge ≥ 3 cm).
// - Grass tufts on the banks and open ground, ferns in the shade (behind the shed, far bank, under trees).
// - Backdrop conifers (whorls of drooping alpha-cut spray cards round a dark core) and alders (lobes of leaf-cluster
//   cards on limbs) from layout.trees: 3 geometries per species, near / far LOD, volume normals (round 3).
// Wind: scenewright-procedural vegetation.md §9 with ctx.lib.windField (WIND_FIELD_GLSL): one gust sample per instance at
// its rest anchor in world space (travelling fronts 12 m apart, one gust per 5 s), closed-form spring response (lag,
// overshoot, recoil past upright, no state), cantilever bend + twist, normals by the inverse-transpose Jacobian
// (windDeformNormal) from the rest position and rest normal. Stiff trees get the same field at a tiny amplitude.
// Rain (env.rain): stronger gusts, wetter (darker, glossier) leaves. All materials are stock MeshStandardMaterial
// (fog, lights, shadows as the rest of the scene) with an onBeforeCompile wind patch.

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------------------------------------------------------
// geometries (unit height: instance scale y = real height, so the wind span is the instance's y scale)
// ---------------------------------------------------------------------------------------------------------------
function finish(THREE, P, C, I) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I); g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
}

/** Strap leaf with a V fold: 3 vertices per row (edge, fold, edge), x = width (instance x scale = leaf width). */
function leafGeo(THREE, segs = 5) {
  const P = [], C = [], I = [];
  for (let i = 0; i <= segs; i++) {
    const y = i / segs;
    const hw = 0.5 * (y < 0.68 ? 1 - 0.25 * y : (1 - y) / 0.32 * 0.83);
    const arc = 0.22 * y * y;                                   // leaf arcs outward (local +z)
    const fold = 0.008 * (1 - y);
    const base = [0.24, 0.3, 0.13], mid = [0.26, 0.34, 0.13], tip = [0.42, 0.38, 0.2];   // r5: pale base removed (shader ao)
    const c = y < 0.15 ? base.map((b, k) => lerp(b, mid[k], y / 0.15)) : y < 0.85 ? mid : mid.map((m, k) => lerp(m, tip[k], (y - 0.85) / 0.15));
    P.push(-hw, y, arc, 0, y, arc - fold, hw, y, arc);
    C.push(...c, ...c.map((k) => k * 1.08), ...c);
    if (i < segs) { const a = i * 3, b = a + 3; I.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2); }
  }
  return finish(THREE, P, C, I);
}

/** Reed-mace stem: thin 5-sided stem with a brown cylindrical head and a bare spike. Radii relative to unit height. */
function stemGeo(THREE) {
  const P = [], C = [], I = [];
  const ring = (y, r, col, sides) => { const s = P.length / 3; for (let k = 0; k < sides; k++) { const a = (k / sides) * Math.PI * 2; P.push(Math.cos(a) * r, y, Math.sin(a) * r); C.push(...col); } return s; };
  const tube = (rings, sides) => { for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < sides; k++) { const a = rings[i] + k, b = rings[i] + (k + 1) % sides, c = rings[i + 1] + k, d = rings[i + 1] + (k + 1) % sides; I.push(a, c, b, b, c, d); } };
  const green = [0.3, 0.36, 0.16], brown = [0.12, 0.06, 0.03], straw = [0.4, 0.34, 0.2];   // r5: head dark brown (~0.04, 0.02, 0.01 after the blade patch)
  const sRings = [0, 0.25, 0.5, 0.72].map((y) => ring(y, 0.0045 * (1 - 0.3 * y), green, 5));
  tube(sRings, 5);
  const hRings = [[0.72, 0.006], [0.735, 0.0105], [0.86, 0.011], [0.875, 0.006]].map(([y, r]) => ring(y, r, brown, 8));
  tube(hRings, 8);
  const tRings = [[0.875, 0.0025], [0.98, 0.0012]].map(([y, r]) => ring(y, r, straw, 4));
  tube(tRings, 4);
  return finish(THREE, P, C, I);
}

/** Grass tuft: `n` arched blades from a small base, unit height. */
function tuftGeo(THREE, rnd, n = 8) {
  const P = [], C = [], I = [];
  for (let b = 0; b < n; b++) {
    const a = rnd() * Math.PI * 2, ox = Math.cos(a) * 0.06 * rnd(), oz = Math.sin(a) * 0.06 * rnd();
    const lean = 0.15 + 0.45 * rnd(), h = 0.6 + 0.4 * rnd(), w = 0.022 + 0.012 * rnd(), dry = rnd() < 0.18;
    const dx = Math.cos(a), dz = Math.sin(a), sx = -dz, sz = dx, segs = 3, s0 = P.length / 3;   // 3 segments: round 2 triangle budget
    for (let i = 0; i <= segs; i++) {
      const t = i / segs, hw = w * (1 - t * 0.92);
      const out = lean * t * t * h, y = h * t * (1 - 0.18 * lean * t);
      const col = dry ? [0.5, 0.44, 0.27] : [lerp(0.24, 0.4, t * t), lerp(0.32, 0.38, t), lerp(0.12, 0.17, t)];
      P.push(ox + dx * out - sx * hw, y, oz + dz * out - sz * hw, ox + dx * out + sx * hw, y, oz + dz * out + sz * hw);
      C.push(...col, ...col);
      if (i < segs) { const q = s0 + i * 2; I.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
    }
  }
  return finish(THREE, P, C, I);
}

/** Fern: `n` arching fronds with paired pinnae, longest in the middle of the frond; unit frond length. */
function fernGeo(THREE, rnd, n = 6) {
  const P = [], C = [], I = [];
  const V = (p, c) => { P.push(p[0], p[1], p[2]); C.push(...c); return P.length / 3 - 1; };
  for (let f = 0; f < n; f++) {
    const a = (f / n) * Math.PI * 2 + rnd() * 0.5, d = [Math.cos(a), 0, Math.sin(a)], side = [-d[2], 0, d[0]];
    const L = 0.75 + 0.25 * rnd(), rise = 0.85 + 0.3 * rnd(), segs = 9;
    const at = (s) => [d[0] * s * L * 0.95, L * rise * (0.95 * s - 0.78 * s * s), d[2] * s * L * 0.95];
    const col = (s) => [lerp(0.16, 0.24, s), lerp(0.26, 0.32, s), lerp(0.08, 0.1, s)];
    let prevA = -1, prevB = -1;
    for (let i = 0; i <= segs; i++) {
      const s = i / segs, p = at(s), w = 0.012 * (1 - s) + 0.002;
      const ia = V([p[0] - side[0] * w, p[1], p[2] - side[2] * w], col(s)), ib = V([p[0] + side[0] * w, p[1], p[2] + side[2] * w], col(s));
      if (prevA >= 0) I.push(prevA, ia, prevB, prevB, ia, ib);
      prevA = ia; prevB = ib;
      if (i > 0 && i < segs) {
        const len = 0.3 * L * Math.pow(Math.sin(Math.PI * clamp((s - 0.05) / 0.95, 0, 1)), 0.7);
        const t2 = at(Math.min(1, s + 0.04)), fw = [t2[0] - p[0], t2[1] - p[1], t2[2] - p[2]];
        for (const sg of [-1, 1]) {
          const tip = [p[0] + side[0] * sg * len + fw[0] * 1.5, p[1] - len * 0.25, p[2] + side[2] * sg * len + fw[2] * 1.5];
          const mid = [p[0] + side[0] * sg * len * 0.5 + fw[0] * 1.2, p[1] - len * 0.05, p[2] + side[2] * sg * len * 0.5 + fw[2] * 1.2];
          const b0 = V(p, col(s)), m0 = V(mid, col(s).map((k) => k * 1.1)), t0 = V(tip, col(s).map((k) => k * 1.15)), b1 = V(t2, col(s));
          I.push(b0, m0, b1, m0, t0, b1);
        }
      }
    }
  }
  return finish(THREE, P, C, I);
}

// ---- trees (round 3): alpha-cut branch cards on a thin trunk, shading normals from the crown volume ------------------
// Critic (round 2): faceted stacked cones and hexagonal blob crowns read as a game asset. Now: every conifer whorl is a
// ring of jittered drooping branch cards (each card a spruce spray drawn in code: axis, side branchlets, hanging
// curtains, needles), some branches missing so the sky shows through, around a thin dark core; every alder lobe is a
// cluster of leaf-cluster cards (round leaves on twigs, ragged outline, holes). Normals come from the crown volume
// (scenewright-procedural forest.md §8.1), never from the card plane: smooth shading, no facets, and both card faces
// shade alike. Textures are drawn once on a canvas (4 cells per species); the trunk and core sample a solid patch.
const TEX = 512, CELL = 0.5, SOLID_UV = [6 / TEX, 6 / TEX];

function makeCanvas(w, h) {
  if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  return new OffscreenCanvas(w, h);
}

/** Stroke many short segments in a few grey buckets (one path per bucket). */
function strokeBuckets(g, buckets, width) {
  g.lineWidth = width;
  buckets.forEach((segs, k) => {
    if (!segs.length) return;
    const v = Math.round(110 + (145 * k) / (buckets.length - 1));
    g.strokeStyle = `rgb(${v},${v},${v})`;
    g.beginPath();
    for (const s of segs) { g.moveTo(s[0], s[1]); g.lineTo(s[2], s[3]); }
    g.stroke();
  });
}

/** Spruce spray in one cell: u along the branch (trunk → tip), v down; the axis sits at v ≈ 0.27, branchlets hang below. */
function drawSpray(g, ox, oy, S, rnd) {
  const ax = [];
  const ph = rnd() * 6;
  for (let i = 0; i <= 12; i++) { const t = i / 12; ax.push([0.02 + 0.95 * t, 0.27 + 0.08 * t * t + 0.012 * Math.sin(t * 9 + ph)]); }
  const twigs = [{ pts: ax, lvl: 0 }];
  for (let t = 0.05; t < 0.93; t += 0.04 + 0.035 * rnd()) {
    const fi = t * 12, i0 = Math.floor(fi), fr = fi - i0, a0 = ax[i0], a1 = ax[Math.min(12, i0 + 1)];
    const base = [lerp(a0[0], a1[0], fr), lerp(a0[1], a1[1], fr)];
    for (const side of [-1, 1, 1]) {
      if (rnd() < 0.18) continue;                                   // missing branchlets: ragged edge, holes
      const len = side < 0 ? 0.12 * (1 - 0.55 * t) * (0.6 + 0.8 * rnd()) : 0.36 * (1 - 0.5 * t) * (0.5 + 0.7 * rnd());
      const ang = side < 0 ? -(0.4 + 0.5 * rnd()) : 0.45 + 0.95 * rnd();
      let dx = Math.cos(ang), dy = Math.sin(ang), p = base.slice();
      const pts = [base];
      for (let k = 1; k <= 6; k++) {
        dy += side > 0 ? 0.13 : 0.05;                               // gravity: the curtains hang
        const l = Math.hypot(dx, dy); p = [p[0] + (dx / l) * len / 6, p[1] + (dy / l) * len / 6]; pts.push(p);
      }
      twigs.push({ pts, lvl: 1 });
    }
  }
  g.lineCap = 'round';
  g.strokeStyle = 'rgb(78,70,62)';
  for (const tw of twigs) {
    g.lineWidth = tw.lvl ? 1.2 : 2.4;
    g.beginPath(); tw.pts.forEach((p, i) => (i ? g.lineTo : g.moveTo).call(g, ox + p[0] * S, oy + p[1] * S)); g.stroke();
  }
  const buckets = Array.from({ length: 7 }, () => []);
  for (const tw of twigs) {
    const pts = tw.pts;
    let total = 0; for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], sl = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / sl, ty = (b[1] - a[1]) / sl;
      for (let d = 0; d < sl; d += 0.0075) {
        const prog = (acc + d) / total, x = a[0] + tx * d, y = a[1] + ty * d;
        for (const s of [-1, 1]) {
          if (rnd() < 0.12) continue;
          const an = s * (0.75 + 0.5 * rnd()), ca = Math.cos(an), sa = Math.sin(an);
          const nx = tx * ca - ty * sa, ny = tx * sa + ty * ca;
          const nl = (0.016 + 0.016 * rnd()) * (1 - 0.45 * prog) * (tw.lvl ? 1 : 1.35);
          // new growth at the tips is lighter; the upper side catches the sky
          const lum = clamp(0.25 + 0.55 * prog * rnd() + 0.25 * rnd() + (s < 0 ? 0.1 : -0.05), 0, 0.999);
          buckets[Math.floor(lum * buckets.length)].push([ox + x * S, oy + y * S, ox + (x + nx * nl) * S, oy + (y + ny * nl) * S]);
        }
      }
      acc += sl;
    }
  }
  strokeBuckets(g, buckets, 1.15);
}

/** Alder leaf cluster in one cell: round leaves on twigs inside a lumpy outline, with holes. */
function drawLeafCluster(g, ox, oy, S, rnd) {
  const lumps = Array.from({ length: 5 + Math.floor(rnd() * 3) }, () => ({ x: 0.5 + (rnd() - 0.5) * 0.34, y: 0.48 + (rnd() - 0.5) * 0.3, r: 0.12 + 0.1 * rnd() }));
  const holes = Array.from({ length: 3 + Math.floor(rnd() * 3) }, () => ({ x: 0.5 + (rnd() - 0.5) * 0.5, y: 0.5 + (rnd() - 0.5) * 0.5, r: 0.03 + 0.04 * rnd() }));
  g.lineCap = 'round'; g.strokeStyle = 'rgb(70,62,56)';
  for (const l of lumps) { g.lineWidth = 1.6; g.beginPath(); g.moveTo(ox + 0.5 * S, oy + 0.97 * S); g.quadraticCurveTo(ox + (0.5 + l.x) * 0.5 * S, oy + 0.75 * S, ox + l.x * S, oy + l.y * S); g.stroke(); }
  const leaves = [];
  for (let i = 0; i < 900 && leaves.length < 420; i++) {
    const x = 0.04 + 0.92 * rnd(), y = 0.04 + 0.92 * rnd();
    let inside = false, depth = 0;
    for (const l of lumps) { const d = Math.hypot(x - l.x, y - l.y); if (d < l.r) { inside = true; depth = Math.max(depth, 1 - d / l.r); } else if (d < l.r + 0.05 && rnd() < 0.25) inside = true; }
    if (!inside || holes.some((h) => Math.hypot(x - h.x, y - h.y) < h.r)) continue;
    const lum = clamp(0.2 + 0.45 * rnd() + 0.3 * (1 - y) - 0.15 * depth, 0, 0.999);
    leaves.push({ x, y, lum, r: 0.018 + 0.013 * rnd(), a: rnd() * Math.PI });
  }
  leaves.sort((p, q) => p.lum - q.lum);                             // darker (inner) leaves first, lit ones on top
  for (const l of leaves) {
    const v = Math.round(100 + 155 * l.lum);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.beginPath(); g.ellipse(ox + l.x * S, oy + l.y * S, l.r * S, l.r * 0.8 * S, l.a, 0, Math.PI * 2); g.fill();
  }
}

/** Canvas atlas: 2 × 2 cells of one kind, plus a solid patch (trunk, core) in the top-left corner. */
function foliageTexture(THREE, rnd, kind) {
  const cv = makeCanvas(TEX, TEX), g = cv.getContext('2d');
  g.clearRect(0, 0, TEX, TEX);
  const S = TEX / 2;
  for (let c = 0; c < 4; c++) (kind === 'spray' ? drawSpray : drawLeafCluster)(g, (c % 2) * S, Math.floor(c / 2) * S, S, rnd);
  g.fillStyle = 'rgb(255,255,255)'; g.fillRect(0, 0, 12, 12);
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false;                                                // v = 0 is the top row of the canvas
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function finishN(THREE, P, N, C, U, I) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I); g.computeBoundingSphere();
  return g;
}
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** Conifer (spruce/fir): unit height, crown radius ≈ 0.27 at the base. Branch cards per whorl around a thin dark core.
 *  `segs` 2 = drooping bent cards (near), 1 = flat cards (far). */
function coniferGeo(THREE, rnd, { tiers = 18, nMax = 11, nMin = 5, segs = 2, coreSides = 9, coreRings = 8, wScale = 1, innerK = 0.4 } = {}) {
  const P = [], N = [], C = [], U = [], I = [];
  const V = (p, n, c, uv) => { P.push(p[0], p[1], p[2]); N.push(n[0], n[1], n[2]); C.push(c[0], c[1], c[2]); U.push(uv[0], uv[1]); return P.length / 3 - 1; };
  // crown volume normal: outward from the axis and up (cone ~ 17° plus sky bias); near the axis straight up
  const volN = (p) => { const r = Math.hypot(p[0], p[2]), k = Math.min(1, r / 0.05); return r < 1e-5 ? [0, 1, 0] : norm3([(p[0] / r) * 0.9 * k, 0.42 + 0.6 * (1 - k), (p[2] / r) * 0.9 * k]); };
  const prof = (f) => 0.2 * Math.pow(1 - f, 0.9) + 0.016;
  // trunk
  const bark = [0.13, 0.1, 0.08];
  const tr = [0, 0.25, 0.6, 0.97].map((y) => { const s = P.length / 3; for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2, r = 0.022 * (1 - y) + 0.003; V([Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(a), 0, Math.sin(a)], bark, SOLID_UV); } return s; });
  for (let j = 0; j + 1 < tr.length; j++) for (let k = 0; k < 6; k++) { const a = tr[j] + k, b = tr[j] + (k + 1) % 6, c = tr[j + 1] + k, d = tr[j + 1] + (k + 1) % 6; I.push(a, c, b, b, c, d); }
  // core: a dark irregular cone inside the whorls (mass, so gaps read as gaps and not as a see-through tree). Round 4
  // (user: "a cone trunk with sparse branches"): thinner (0.5 -> 0.3 of the crown profile), darker, and more ragged, so
  // it reads as shadow between the branches; the inner tiers get a second, shorter ring of hanging cards (below).
  const coreCol = [0.022, 0.03, 0.02], rings = [];
  for (let j = 0; j < coreRings; j++) {
    const f = j / (coreRings - 1), y = lerp(0.16, 0.95, f), s = P.length / 3;
    for (let k = 0; k < coreSides; k++) {
      const a = (k / coreSides) * Math.PI * 2, r = prof(lerp(0.0, 1, f)) * 0.3 * (0.6 + 0.8 * rnd());
      const p = [Math.cos(a) * r, y + 0.01 * (rnd() - 0.5), Math.sin(a) * r];
      V(p, volN(p), coreCol, SOLID_UV);
    }
    rings.push(s);
  }
  for (let j = 0; j + 1 < rings.length; j++) for (let k = 0; k < coreSides; k++) { const a = rings[j] + k, b = rings[j] + (k + 1) % coreSides, c = rings[j + 1] + k, d = rings[j + 1] + (k + 1) % coreSides; I.push(a, c, b, b, c, d); }
  const tip = V([0, 1.0, 0], [0, 1, 0], coreCol, SOLID_UV), last = rings[rings.length - 1];
  for (let k = 0; k < coreSides; k++) I.push(last + k, tip, last + (k + 1) % coreSides);
  // whorls of branch cards
  const colIn = [0.06, 0.085, 0.055], colOut = [0.1, 0.135, 0.08];
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1), y = lerp(0.2, 0.965, f) + 0.012 * (rnd() - 0.5);
    const R = prof(f) * (0.85 + 0.3 * rnd());
    const n = Math.max(2, Math.round(lerp(nMax, nMin, f) * (0.85 + 0.3 * rnd())));
    const rot = rnd() * Math.PI * 2, tierShade = lerp(0.8, 1.1, f);
    // round 4: inner cards (shorter, darker, hanging more) between the outer ones on the lower 80 % of the crown
    const nIn = f < 0.8 ? Math.max(1, Math.round(n * innerK)) : 0;
    for (let b = 0; b < n + nIn; b++) {
      const inner = b >= n;
      if (!inner && f < 0.85 && rnd() < 0.1) continue;               // a missing branch: the sky shows through
      const a = inner ? rot + ((b - n + 0.5 + (rnd() - 0.5) * 0.6) / nIn) * Math.PI * 2 : rot + ((b + (rnd() - 0.5) * 0.7) / n) * Math.PI * 2;
      const len = R * (inner ? 0.5 + 0.2 * rnd() : 0.8 + 0.45 * rnd()), W = (len * (0.62 + 0.25 * rnd()) + 0.012) * wScale;
      const dir = [Math.cos(a), 0, Math.sin(a)], sg = rnd() < 0.5 ? 1 : -1, tan = [-Math.sin(a) * sg, 0, Math.cos(a) * sg];
      const roll = inner ? lerp(0.9, 1.5, rnd()) : lerp(0.35, 1.4, rnd()), cr = Math.cos(roll), sr = Math.sin(roll);
      const side = [tan[0] * cr, -sr, tan[2] * cr];                  // card "down" direction: from flat to hanging
      const droop = len * lerp(0.55, 0.2, f) * (0.7 + 0.6 * rnd()), rise = len * 0.15;
      const cell = Math.floor(rnd() * 4), cu = (cell % 2) * CELL, cv = Math.floor(cell / 2) * CELL, e = 0.006;
      const shade = tierShade * (0.85 + 0.3 * rnd()) * (inner ? 0.72 : 1);
      const r0 = 0.012 + 0.02 * (1 - f), s0 = P.length / 3;
      for (let i = 0; i <= segs; i++) {
        const s = i / segs;
        const p = [dir[0] * (r0 + len * s), y + rise * s - droop * s * s, dir[2] * (r0 + len * s)];
        const col = colIn.map((q, k) => lerp(q, colOut[k], s) * shade);
        const top = [p[0] - side[0] * 0.28 * W, p[1] - side[1] * 0.28 * W, p[2] - side[2] * 0.28 * W];
        const bot = [p[0] + side[0] * 0.72 * W, p[1] + side[1] * 0.72 * W, p[2] + side[2] * 0.72 * W];
        const u = cu + e + (CELL - 2 * e) * s;
        bot[1] = Math.max(bot[1], 0.03);                             // the lowest sprays rest on the ground, not in it
        V(top, volN(top), col, [u, cv + e]); V(bot, volN(bot), col, [u, cv + CELL - e]);
        if (i < segs) { const q = s0 + i * 2; I.push(q, q + 1, q + 2, q + 2, q + 1, q + 3); }
      }
    }
  }
  return finishN(THREE, P, N, C, U, I);
}

/** Alder: a slightly bent trunk, limbs to each lobe, each lobe a cluster of leaf-cluster cards; unit height, crown
 *  radius ≈ 0.3. Normals blend the crown ellipsoid and the lobe sphere (lobes read as soft lumps). */
function alderGeo(THREE, rnd, { lobes = 12, cards = 9, cardScale = 1, limbs = true, sides = 7 } = {}) {
  const P = [], N = [], C = [], U = [], I = [];
  const V = (p, n, c, uv) => { P.push(p[0], p[1], p[2]); N.push(n[0], n[1], n[2]); C.push(c[0], c[1], c[2]); U.push(uv[0], uv[1]); return P.length / 3 - 1; };
  const bark = [0.2, 0.18, 0.15];
  const tube = (pts, r0, r1, nS) => {
    const starts = [];
    pts.forEach((p, j) => {
      const q = pts[Math.min(pts.length - 1, j + 1)], o = pts[Math.max(0, j - 1)];
      const dn = norm3([q[0] - o[0], q[1] - o[1], q[2] - o[2]]), ref = Math.abs(dn[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      const u = norm3([dn[1] * ref[2] - dn[2] * ref[1], dn[2] * ref[0] - dn[0] * ref[2], dn[0] * ref[1] - dn[1] * ref[0]]);
      const v = [dn[1] * u[2] - dn[2] * u[1], dn[2] * u[0] - dn[0] * u[2], dn[0] * u[1] - dn[1] * u[0]];
      const r = lerp(r0, r1, j / (pts.length - 1)), s = P.length / 3;
      for (let k = 0; k < nS; k++) {
        const t = (k / nS) * Math.PI * 2, c = Math.cos(t), sn = Math.sin(t), n = [u[0] * c + v[0] * sn, u[1] * c + v[1] * sn, u[2] * c + v[2] * sn];
        V([p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r], n, bark, SOLID_UV);
      }
      starts.push(s);
    });
    for (let j = 0; j + 1 < starts.length; j++) for (let k = 0; k < nS; k++) { const a = starts[j] + k, b = starts[j] + (k + 1) % nS, c = starts[j + 1] + k, d = starts[j + 1] + (k + 1) % nS; I.push(a, c, b, b, c, d); }
  };
  const bend = (rnd() - 0.5) * 0.04;
  const trunkAt = (y) => [bend * y * y * 2, y, bend * 0.5 * y];
  tube([0, 0.3, 0.6, 0.78].map(trunkAt), 0.03, 0.01, sides);
  const cc = [0, 0.64, 0], rx = 0.21, ry = 0.27;
  const lob = [];
  for (let i = 0; i < lobes; i++) {
    let d; do { d = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1]; } while (Math.hypot(...d) > 1 || Math.hypot(...d) < 0.2);
    d = norm3(d); const fr = lerp(0.45, 1.0, Math.sqrt(rnd()));
    const c = [cc[0] + d[0] * rx * fr, Math.max(0.36, cc[1] + d[1] * ry * fr), cc[2] + d[2] * rx * fr];
    lob.push({ c, r: lerp(0.075, 0.125, rnd()), fr });
  }
  if (limbs) for (const l of lob) { const y0 = clamp(l.c[1] - 0.16, 0.3, 0.72), b0 = trunkAt(y0); tube([b0, [l.c[0] * 0.55 + b0[0] * 0.45, (l.c[1] + y0) / 2 + 0.02, l.c[2] * 0.55 + b0[2] * 0.45], [l.c[0] * 0.85, l.c[1] - 0.02, l.c[2] * 0.85]], 0.009, 0.004, 4); }
  for (const l of lob) {
    for (let k = 0; k < cards; k++) {
      let o; do { o = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1]; } while (Math.hypot(...o) > 1);
      const p = [l.c[0] + o[0] * l.r * 0.7, l.c[1] + o[1] * l.r * 0.6, l.c[2] + o[2] * l.r * 0.7];
      const n0 = norm3([(p[0] - cc[0]) / rx + (rnd() - 0.5) * 1.2, (p[1] - cc[1]) / ry + (rnd() - 0.5) * 1.2, (p[2] - cc[2]) / rx + (rnd() - 0.5) * 1.2]);
      const ref = Math.abs(n0[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      let ta = norm3([n0[1] * ref[2] - n0[2] * ref[1], n0[2] * ref[0] - n0[0] * ref[2], n0[0] * ref[1] - n0[1] * ref[0]]);
      let bt = [n0[1] * ta[2] - n0[2] * ta[1], n0[2] * ta[0] - n0[0] * ta[2], n0[0] * ta[1] - n0[1] * ta[0]];
      const ang = rnd() * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
      [ta, bt] = [ta.map((q, i) => q * ca + bt[i] * sa), ta.map((q, i) => -q * sa + bt[i] * ca)];
      const h = l.r * cardScale * lerp(0.75, 1.05, rnd());
      const cell = Math.floor(rnd() * 4), cu = (cell % 2) * CELL, cv = Math.floor(cell / 2) * CELL, e = 0.006;
      const shade = (0.75 + 0.3 * l.fr) * (0.85 + 0.3 * rnd());
      const col = [lerp(0.085, 0.125, rnd()) * shade, lerp(0.12, 0.16, rnd()) * shade, lerp(0.065, 0.085, rnd()) * shade];
      const s0 = P.length / 3;
      for (const [a, b2] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const q = [p[0] + (ta[0] * a + bt[0] * b2) * h, p[1] + (ta[1] * a + bt[1] * b2) * h, p[2] + (ta[2] * a + bt[2] * b2) * h];
        const nv = norm3([(q[0] - cc[0]) / rx * 0.7 + (q[0] - l.c[0]) / l.r * 0.45, (q[1] - cc[1]) / ry * 0.7 + (q[1] - l.c[1]) / l.r * 0.45 + 0.25, (q[2] - cc[2]) / rx * 0.7 + (q[2] - l.c[2]) / l.r * 0.45]);
        V(q, nv, col, [cu + e + (CELL - 2 * e) * (a * 0.5 + 0.5), cv + e + (CELL - 2 * e) * (b2 * 0.5 + 0.5)]);
      }
      I.push(s0, s0 + 2, s0 + 1, s0 + 1, s0 + 2, s0 + 3);
    }
  }
  return finishN(THREE, P, N, C, U, I);
}

// ---------------------------------------------------------------------------------------------------------------
// wind patch (shared by every vegetation material; each patch has its own customProgramCacheKey)
// ---------------------------------------------------------------------------------------------------------------
// Round 5 (light critic: grass and cattail blades self-lit, lime against the blue dusk, popping forward): `blade` shades
// low cover like the ground it grows from. Albedo desaturated and scaled toward the wet-ground value (the palette's wet
// moss and reeds #4f5a3a ≈ linear 0.08, 0.10, 0.04), darkened base to tip (× ao at the root, the clump shades itself;
// vegetation.md §3), the same factor on the sky reflection, and the shading normal leaned toward world up (a thin blade
// lit by its own side normal catches the sky and the forge on every blade at once).
function windPatch(ctx, mat, key, U, { bendK, twistK, rainDark = 0.82, rainRough = 0.32, blade = null }) {
  const { windField } = ctx.lib;
  const local = { uBendK: { value: bendK }, uTwistK: { value: twistK } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, local);
    const req = (src, a, b) => { if (!src.includes(a)) ctx.logError('vegetation shader', `${key}: missing ${a}`); return src.replace(a, b); };
    sh.vertexShader = req(sh.vertexShader, '#include <common>', `#include <common>
uniform float uWT; uniform float uWStr; uniform vec3 uWDir; uniform vec3 uWWave; uniform float uBendK; uniform float uTwistK;
attribute float aWindId;
${blade ? 'varying float vVegH;' : ''}
${windField.WIND_FIELD_GLSL}`);
    sh.vertexShader = req(sh.vertexShader, '#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
  mat4 wIM = modelMatrix;
  #ifdef USE_INSTANCING
    wIM = modelMatrix * instanceMatrix;
  #endif
  vec3 wAnchor = (wIM * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 wRest = (wIM * vec4(position, 1.0)).xyz;
  float wSpan = length(mat3(wIM)[1]);
  vec3 wg = windInstanceGust(uWT, 5.0, uWStr, wAnchor, uWWave, uint(max(aWindId, 0.0)));
  vec2 wPose = vec2(uBendK * wSpan * wg.x, uTwistK * wg.y);
  mat3 wF = windFrame(vec3(0.0, 1.0, 0.0), uWDir);
  vec3 wNW = normalize(transpose(mat3(viewMatrix)) * transformedNormal);
  transformedNormal = mat3(viewMatrix) * windDeformNormal(wRest, wNW, wAnchor, wF, wSpan, wPose);`);
    sh.vertexShader = req(sh.vertexShader, '#include <project_vertex>', `${blade ? 'vVegH = position.y;' : ''}
  vec4 mvPosition = viewMatrix * vec4(windDeform(wRest, wAnchor, wF, wSpan, wPose), 1.0);
  gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = req(sh.fragmentShader, '#include <common>', `#include <common>\nuniform float uRain;${blade ? '\nvarying float vVegH;' : ''}`);
    const f = (x) => x.toFixed(3);
    sh.fragmentShader = req(sh.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix(roughnessFactor, ${f(rainRough)}, uRain * 0.8);
  diffuseColor.rgb *= mix(1.0, ${f(rainDark)}, uRain);
  float vegAO = 1.0;
${blade ? `  {
    float vegL = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(vegL), mix(${f(blade.desat * 0.5)}, ${f(blade.desat)}, uRain)) * ${f(blade.albK)};   // dry: half the desaturation
    vegAO = mix(${f(blade.ao)}, 1.0, smoothstep(0.0, ${f(blade.aoH ?? 0.6)}, vVegH));
    diffuseColor.rgb *= vegAO;
  }` : ''}`);
    if (blade) {
      sh.fragmentShader = req(sh.fragmentShader, '#include <normal_fragment_begin>', `#include <normal_fragment_begin>
  normal = normalize(mix(normal, normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0)), ${f(blade.upN)}));`);
      sh.fragmentShader = req(sh.fragmentShader, '#include <lights_fragment_end>', `#include <lights_fragment_end>
  reflectedLight.indirectSpecular *= vegAO;
  reflectedLight.directSpecular *= mix(1.0, vegAO, 0.6);`);
    }
  };
  mat.customProgramCacheKey = () => `b1-veg-${key}${blade ? '-b5' : ''}`;
  return local;
}

export function create(ctx) {
  const { THREE, layout, scene } = ctx;
  const C = layout.creek, Tn = layout.terrain, B = layout.boulder;
  const rnd = ctx.rng('b1-vegetation');
  const geoRnd = ctx.rng('b1-veg-geo');
  const density = ctx.quality.vegDensity ?? 1;
  const terrainMod = ctx.modules.terrain;
  const pathDist = terrainMod?.pathDistance || (() => 9);

  // wind: blowing roughly downstream and across, fronts 12 m apart, one gust per 5 s
  const wdir = new THREE.Vector3(-0.86, 0, 0.5).normalize();
  const U = {
    uWT: { value: ctx.time.t }, uWStr: { value: 0.4 }, uWDir: { value: wdir.clone() },
    uWWave: { value: wdir.clone().multiplyScalar(1 / 12) }, uRain: { value: ctx.env.rain },
  };
  const windStrength = () => 0.32 + 0.45 * ctx.env.rain;

  const group = new THREE.Group(); group.name = 'vegetation'; scene.add(group);
  const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), e3 = new THREE.Euler(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3();
  const col = new THREE.Color();
  const geos = [], mats = [];
  let windIdNext = 1;
  const stats = { reedLeaves: 0, reedStems: 0, reedsOnWater: 0, tufts: 0, ferns: 0, trees: 0, triangles: 0 };

  function instanced(geo, mat, list, name) {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
    const ids = new Float32Array(Math.max(1, list.length));
    list.forEach((it, i) => {
      e3.set(it.rx || 0, it.ry || 0, it.rz || 0, 'YXZ'); qt.setFromEuler(e3);
      m4.compose(v3.set(it.x, it.y, it.z), qt, s3.set(it.sx, it.sy, it.sz));
      mesh.setMatrixAt(i, m4);
      mesh.setColorAt(i, col.setRGB(it.c[0], it.c[1], it.c[2]));
      ids[i] = windIdNext++;
    });
    mesh.count = list.length;
    geo.setAttribute('aWindId', new THREE.InstancedBufferAttribute(ids, 1));
    mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere(); mesh.computeBoundingBox?.();
    mesh.name = name;
    group.add(mesh);
    geos.push(geo); mats.push(mat);
    stats.triangles += (geo.index.count / 3) * list.length;
    return mesh;
  }
  const leafMat = (key, opts = {}) => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: opts.rough ?? 0.6, metalness: 0, side: THREE.DoubleSide });
    windPatch(ctx, m, key, U, opts);
    ctx.materials.register(`veg-${key}`, m, ['plant', 'organic']);
    return m;
  };

  // ---- reeds --------------------------------------------------------------------------------------------------------
  const onBank = (x, z) => C.nearest(x, z).edge >= 0.03;
  const leaves = [], stems = [];
  for (const r of layout.reeds) {
    const mace = rnd() < 0.4;
    const nLeaves = Math.round(r.n * density);
    for (let i = 0; i < nLeaves + (mace ? 4 : 0); i++) {
      let x = 0, z = 0, ok = false;
      for (let tries = 0; tries < 8 && !ok; tries++) {
        const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * r.r;
        x = r.x + Math.cos(a) * d; z = r.z + Math.sin(a) * d;
        ok = onBank(x, z);
      }
      if (!ok) {
        // the clump centre sits at the water line: plant this stem 6 cm up the bank, straight across from the creek
        const n = C.nearest(x, z), sm = C.sample(n.u), e = n.side * (sm.width / 2 + 0.06);
        x = sm.x + sm.nx * e; z = sm.z + sm.nz * e;
      }
      const y = Tn.height(x, z) - 0.02;
      const toOut = Math.atan2(z - r.z, x - r.x);
      const isStem = mace && i >= nLeaves;
      const h = r.h * (isStem ? lerp(1.0, 1.25, rnd()) : lerp(0.55, 1.0, rnd()));
      const dry = rnd() < 0.22;
      const tint = dry ? [1.35, 1.15, 1.25] : [lerp(0.85, 1.1, rnd()), lerp(0.9, 1.1, rnd()), lerp(0.85, 1.05, rnd())];
      if (isStem) stems.push({ x, y, z, ry: rnd() * 6.283, rx: (rnd() - 0.5) * 0.12, rz: (rnd() - 0.5) * 0.12, sx: h, sy: h, sz: h, c: [1, 1, 1] });
      else leaves.push({ x, y, z, ry: -toOut + Math.PI / 2 + (rnd() - 0.5) * 1.2, rx: lerp(0.05, 0.38, rnd()), rz: 0, sx: lerp(0.012, 0.022, rnd()), sy: h, sz: h, c: tint });
    }
  }
  stats.reedLeaves = leaves.length; stats.reedStems = stems.length;
  stats.reedsOnWater = [...leaves, ...stems].filter((p) => C.nearest(p.x, p.z).edge < 0).length;
  const reedLeafMesh = instanced(leafGeo(THREE), leafMat('reedleaf', { bendK: 0.24, twistK: 0.5, rough: 0.55, rainRough: 0.4, blade: { desat: 0.4, albK: 0.36, ao: 0.3, aoH: 0.55, upN: 0.35 } }), leaves, 'reedLeaves');
  const reedStemMesh = instanced(stemGeo(THREE), leafMat('reedstem', { bendK: 0.18, twistK: 0.2, rough: 0.6, rainRough: 0.42, blade: { desat: 0.15, albK: 0.35, ao: 0.3, aoH: 0.5, upN: 0.3 } }), stems, 'reedStems');
  reedLeafMesh.receiveShadow = reedStemMesh.receiveShadow = true;
  ctx.claim('reeds', reedLeafMesh); ctx.claim('reeds', reedStemMesh);

  // ---- ground cover: grass tufts and ferns ------------------------------------------------------------------------------
  const viewPts = Object.entries(layout.views).filter(([k]) => k !== 'inspect').map(([, v]) => v.pos);
  const pad = layout.shed, tr = layout.trough;
  const blocked = (x, z, margin) => {
    if (x > pad.inner.x0 - 0.5 && x < pad.inner.x1 + 0.5 && z > pad.inner.z0 - 0.5 && z < pad.inner.z1 + 0.7) return true;   // shed
    if (Math.abs(x - tr.x) < tr.d / 2 + 0.5 && Math.abs(z - tr.z) < tr.w / 2 + 0.5) return true;                              // trough
    const sp = tr.spout; if (sp) { const ax = sp.from[0], az = sp.from[2], bx = sp.outlet[0], bz = sp.outlet[2]; const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1, f = clamp(((x - ax) * ex + (z - az) * ez) / l2, 0, 1); if (Math.hypot(x - ax - ex * f, z - az - ez * f) < 0.35) return true; }
    if (Math.hypot(x - B.x, z - B.z) < B.r * 1.35 + margin) return true;                                                     // boulder
    if (layout.mudbank.contains(x, z)) return true;
    if (pathDist(x, z) < 0.12) return true;
    if (viewPts.some((p) => Math.hypot(p[0] - x, p[2] - z) < 0.9)) return true;
    return false;
  };
  const treeNear = (x, z) => layout.trees.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + 1.2);
  const tufts = [], ferns = [];
  const nTuft = Math.round(520 * density), nFern = Math.round(80 * density);
  for (let tries = 0; tries < 9000 && (tufts.length < nTuft || ferns.length < nFern); tries++) {
    const x = lerp(-22, 16, rnd()), z = lerp(-9, 19, rnd());
    const n = C.nearest(x, z);
    if (n.edge < 0.12 || blocked(x, z, 0.1)) continue;
    const y = Tn.height(x, z);
    const shade = (z < -2.6 ? 0.6 : 0) + (n.side > 0 && n.edge > 1.6 ? 0.45 : 0) + (treeNear(x, z) ? 0.5 : 0);
    const nearCam = Math.min(...viewPts.map((p) => Math.hypot(p[0] - x, p[2] - z)));
    if (nearCam > 14 && rnd() < 0.6) continue;                // detail where a camera looks
    if (ferns.length < nFern && rnd() < 0.12 + shade * 0.5) {
      const s = lerp(0.45, 0.8, rnd());
      ferns.push({ x, y: y - 0.02, z, ry: rnd() * 6.283, sx: s, sy: s, sz: s, c: [lerp(0.85, 1.1, rnd()), lerp(0.9, 1.1, rnd()), 1] });
    } else if (tufts.length < nTuft) {
      const bank = 1 - sstep(0.3, 3.5, n.edge);
      if (rnd() > 0.35 + 0.6 * bank) continue;
      const s = lerp(0.22, 0.42, rnd()) * (1 + 0.4 * bank);
      tufts.push({ x, y: y - 0.01, z, ry: rnd() * 6.283, sx: s * lerp(0.9, 1.4, rnd()), sy: s, sz: s * lerp(0.9, 1.4, rnd()), c: [lerp(0.85, 1.15, rnd()), lerp(0.9, 1.1, rnd()), lerp(0.85, 1.05, rnd())] });
    }
  }
  stats.tufts = tufts.length; stats.ferns = ferns.length;
  const tuftMesh = instanced(tuftGeo(THREE, geoRnd), leafMat('tuft', { bendK: 0.2, twistK: 0.3, rough: 0.7, rainRough: 0.42, blade: { desat: 0.4, albK: 0.34, ao: 0.3, aoH: 0.6, upN: 0.5 } }), tufts, 'grassTufts');
  const fernMesh = instanced(fernGeo(THREE, geoRnd), leafMat('fern', { bendK: 0.1, twistK: 0.25, rough: 0.65, rainRough: 0.42, blade: { desat: 0.3, albK: 0.5, ao: 0.4, aoH: 0.35, upN: 0.3 } }), ferns, 'ferns');
  tuftMesh.receiveShadow = fernMesh.receiveShadow = true;

  // ---- backdrop trees ------------------------------------------------------------------------------------------------------
  // Round 3: three geometries per species (own seeds), per-instance height × 0.8–1.22 on top of the layout's spread
  // (std/mean ≥ 0.15, reported as treeScaleCV), random yaw, lean on both axes.
  const NV = 3;
  const conifers = [], alders = [];
  for (const t of layout.trees) {
    const hm = lerp(0.8, 1.22, rnd()), wm = lerp(0.88, 1.08, rnd()) * Math.sqrt(hm);
    const it = { x: t.x, y: t.y - 0.12, z: t.z, ry: rnd() * 6.283, rx: t.lean + (rnd() - 0.5) * 0.07, rz: (rnd() - 0.5) * 0.07,
      sy: t.h * hm, c: [lerp(0.8, 1.15, rnd()), lerp(0.85, 1.12, rnd()), lerp(0.85, 1.1, rnd())], v: Math.floor(rnd() * NV) };
    if (t.kind === 'conifer') { it.sx = it.sz = (t.r / 0.27) * wm; conifers.push(it); } else { it.sx = it.sz = (t.r / 0.3) * wm; alders.push(it); }
  }
  const cvOf = (a) => { const m = a.reduce((s, x) => s + x, 0) / (a.length || 1); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length || 1)) / (m || 1); };
  stats.treeScaleCV = { conifer: +cvOf(conifers.map((i) => i.sy)).toFixed(3), alder: +cvOf(alders.map((i) => i.sy)).toFixed(3) };
  // Distance LOD that follows the camera (procedural SKILL.md principle 3): within LOD_NEAR m the full tree (bent cards,
  // more whorls / lobes, limbs), beyond LOD_FAR a light one of the same variant (flat cards, fewer and wider); between
  // the two a tree keeps its level (hysteresis, no flicker). Reassigned only when the camera has moved > 1.5 m; the
  // reflection pass uses the same set. Shadows: only near trees cast (alpha-tested depth); trees receive none (no acne
  // on cards, nothing casts on them at 15–60 m).
  const LOD_NEAR = 16, LOD_FAR = 20;
  const sprayTex = foliageTexture(THREE, ctx.rng('b1-tree-tex-spray'), 'spray');
  const leafTex = foliageTexture(THREE, ctx.rng('b1-tree-tex-leaf'), 'leaf');
  const cardMat = (key, map) => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, map, alphaTest: 0.42, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
    windPatch(ctx, m, key, U, { bendK: 0.012, twistK: 0.02, rainDark: 0.85, rainRough: 0.55 });
    const wind = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      wind(sh, r);
      // volume normals on both faces (no flip on back faces: a card is a tuft of needles, not a sheet)
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
  normal = normalize(vNormal); nonPerturbedNormal = normal;`);
      // keep the cut-out from thinning away in small mips: raise alpha with the mip level before the alpha test
      sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>', `{
    vec2 tcx = dFdx(vMapUv * ${TEX}.0), tcy = dFdy(vMapUv * ${TEX}.0);
    float mipL = 0.5 * log2(max(max(dot(tcx, tcx), dot(tcy, tcy)), 1e-8));
    diffuseColor.a = clamp(diffuseColor.a * (1.0 + 0.3 * max(mipL, 0.0)), 0.0, 1.0);
  }
  #include <alphatest_fragment>`);
      if (!sh.fragmentShader.includes('nonPerturbedNormal = normal;') || !sh.fragmentShader.includes('mipL')) ctx.logError('vegetation shader', `${key}: card patch missing`);
    };
    ctx.materials.register(`veg-${key}`, m, ['plant', 'organic']);
    return m;
  };
  const conMat = cardMat('conifer-cards', sprayTex), alderMat = cardMat('alder-cards', leafTex);
  const lodSets = [];
  for (let v = 0; v < NV; v++) {
    const cr = ctx.rng(`b1-conifer-${v}`), cl = ctx.rng(`b1-conifer-lo-${v}`), ar = ctx.rng(`b1-alder-${v}`), al = ctx.rng(`b1-alder-lo-${v}`);
    const tiersHi = 16 + v * 2, lobesHi = 11 + v;
    lodSets.push({ kind: 'conifer', list: conifers.filter((i) => i.v === v),
      hiGeo: coniferGeo(THREE, cr, { tiers: tiersHi, nMax: 13 - v, nMin: 6, segs: 2 }),
      loGeo: coniferGeo(THREE, cl, { tiers: 12 + v, nMax: 9, nMin: 4, segs: 1, coreSides: 6, coreRings: 5, wScale: 1.2, innerK: 0.3 }) });
    lodSets.push({ kind: 'alder', list: alders.filter((i) => i.v === v),
      hiGeo: alderGeo(THREE, ar, { lobes: lobesHi, cards: 9 }),
      loGeo: alderGeo(THREE, al, { lobes: 8 + v, cards: 4, cardScale: 1.45, limbs: false, sides: 5 }) });
  }
  const triOf = (m) => m.geometry.index.count / 3;
  const vegTriBase = stats.triangles;
  for (const [n, L] of lodSets.entries()) {
    L.hi = instanced(L.hiGeo, L.kind === 'conifer' ? conMat : alderMat, L.list, `${L.kind}${n >> 1}`);
    L.lo = instanced(L.loGeo, L.kind === 'conifer' ? conMat : alderMat, L.list, `${L.kind}${n >> 1}Lod`);
  }
  stats.triangles = vegTriBase;
  stats.treeVariants = { conifer: new Set(conifers.map((i) => i.v)).size, alder: new Set(alders.map((i) => i.v)).size };
  stats.treeTris = Object.fromEntries(lodSets.map((L, n) => [`${L.kind}${n >> 1}`, [triOf(L.hi), triOf(L.lo)]]));
  for (const L of lodSets) {
    L.ids = Float32Array.from(L.hi.geometry.attributes.aWindId.array);
    L.rest = L.list.map((_, i) => { const m = new THREE.Matrix4(); L.hi.getMatrixAt(i, m); return m; });
    L.far = L.list.map(() => false); L.hiTri = triOf(L.hi); L.loTri = triOf(L.lo);
    L.hi.receiveShadow = L.lo.receiveShadow = false; L.hi.castShadow = true; L.lo.castShadow = false;
    ctx.claim('trees', L.hi); ctx.claim('trees', L.lo);
  }
  const meshes = lodSets.flatMap((L) => [L.hi, L.lo]);
  const lodCam = new THREE.Vector3(1e9, 0, 0), camNow = new THREE.Vector3(), ctmp = new THREE.Color();
  stats.treeLod = { near: 0, far: 0 };
  function assignLod(force) {
    const cam = ctx.camera; if (!cam) return;
    camNow.setFromMatrixPosition(cam.matrixWorld);
    if (!force && camNow.distanceToSquared(lodCam) < 1.5 * 1.5) return;
    lodCam.copy(camNow);
    let tri = vegTriBase, nNear = 0, nFar = 0;
    for (const L of lodSets) {
      let h = 0, l = 0;
      const idH = L.hi.geometry.attributes.aWindId, idL = L.lo.geometry.attributes.aWindId;
      L.list.forEach((it, i) => {
        const d = Math.hypot(it.x - camNow.x, it.z - camNow.z);
        if (d > LOD_FAR) L.far[i] = true; else if (d < LOD_NEAR) L.far[i] = false;
        const m = L.far[i] ? L.lo : L.hi, k = L.far[i] ? l++ : h++;
        m.setMatrixAt(k, L.rest[i]); m.setColorAt(k, ctmp.setRGB(it.c[0], it.c[1], it.c[2]));
        (L.far[i] ? idL : idH).array[k] = L.ids[i];
      });
      L.hi.count = h; L.lo.count = l;
      for (const m of [L.hi, L.lo]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.computeBoundingSphere(); }
      idH.needsUpdate = idL.needsUpdate = true;
      tri += h * L.hiTri + l * L.loTri; nNear += h; nFar += l;
    }
    stats.triangles = tri; stats.treeLod = { near: nNear, far: nFar };
  }
  stats.trees = layout.trees.length;

  const update = (dt, t) => {
    assignLod(false);
    U.uWT.value = t;
    U.uWStr.value = windStrength();
    U.uRain.value = ctx.env.rain;
  };
  ctx.registerWarmup((env) => { U.uRain.value = env.rain; });
  update(0, ctx.time.t);

  return {
    group, stats, wind: { dir: wdir, uniforms: U, strength: windStrength },
    update,
    check() {
      return {
        invariants: [
          { name: 'reedsOnWater', ok: stats.reedsOnWater === 0, value: stats.reedsOnWater },
          { name: 'vegetationTriangles', ok: stats.triangles <= 150000, value: Math.round(stats.triangles) },
          { name: 'vegTris', ok: stats.triangles <= 110000, value: Math.round(stats.triangles) },
          { name: 'treeVariants', ok: stats.treeVariants.conifer >= 3 && stats.treeVariants.alder >= 3, value: stats.treeVariants },
          { name: 'treeScaleCV', ok: stats.treeScaleCV.conifer >= 0.15 && stats.treeScaleCV.alder >= 0.15, value: stats.treeScaleCV },
        ],
        info: { ...stats, triangles: Math.round(stats.triangles) },
      };
    },
    dispose() { geos.forEach((g) => g.dispose()); new Set(mats).forEach((m) => m.dispose()); sprayTex.dispose(); leafTex.dispose(); scene.remove(group); },
  };
}
