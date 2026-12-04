// materials.js — every surface of demo 11 (Rain at the lantern shop), generated in code only (no image files).
//
// Method (scenewright-materials): baked PBR sets on the CPU in a Web Worker (albedo sRGB + height in alpha, ORM with a cause mask
// in B, tangent normal from a 3×3 Sobel on height in metres), 128² preview first, full size after, so the page never
// freezes; render-time shader patches (onBeforeCompile) add what depends on the world: rising damp at the wall foot,
// eave staining, moss by facing on bark, algae at the waterline, wetness on sky-facing faces with puddles in low
// paving, macro variation against tiling. Lanterns, far silhouettes and jars are shader-only.
// Noise and packing follow plugin/scenewright/skills/scenewright-materials/templates/matcore.js (seamless gradient noise, fbm, Voronoi,
// cavity AO, Sobel normal); values follow templates/physical-values.js. Grain: recipe sawn-plank-wood; moss: recipe
// moss-on-limbs; lantern silk: recipe satin-weave; brass: recipe brushed-anisotropic-fake adapted to a mesh
// (MeshPhysicalMaterial anisotropy); jars: the cheap glass path (glass-liquid.md §5).
//
// UV convention (CONTRACT.md): UVs in metres, u along the surface's horizontal, v up (walls) or down-slope (roofs).
// API: createMaterials(ctx) → { get(name, opts), check(), dispose(), onContextRestored(), setWetness(w), ready }.

// ------------------------------------------------------------------------------------------------------------------
// Bake library: runs inside the worker (stringified) and, as a fallback, on the main thread in time slices.
// ------------------------------------------------------------------------------------------------------------------
function bakeLib() {
  const mod = (a, n) => ((a % n) + n) % n;
  function hash2(x, y, seed) {
    let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  function grad(ix, iy, px, py, seed, dx, dy) {
    const a = hash2(mod(ix, px), mod(iy, py), seed) * 6.283185307;
    return Math.cos(a) * dx + Math.sin(a) * dy;
  }
  // seamless gradient noise, (x, y) in cells, repeats after px × py cells, returns ~[0, 1]
  function gnoise(x, y, px, py, seed) {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fade(fx), v = fade(fy);
    const n00 = grad(ix, iy, px, py, seed, fx, fy), n10 = grad(ix + 1, iy, px, py, seed, fx - 1, fy);
    const n01 = grad(ix, iy + 1, px, py, seed, fx, fy - 1), n11 = grad(ix + 1, iy + 1, px, py, seed, fx - 1, fy - 1);
    const n = (n00 * (1 - u) + n10 * u) * (1 - v) + (n01 * (1 - u) + n11 * u) * v;
    return Math.min(1, Math.max(0, 0.5 + n * 0.7071));
  }
  // fbm over the tile [0,1)²: px × py periods in the first octave
  function fbm(u, v, px, py, oct, seed) {
    let amp = 1, sum = 0, norm = 0;
    for (let o = 0; o < oct; o++) {
      sum += amp * (gnoise(u * px, v * py, px, py, seed + o * 101) - 0.5);
      norm += amp; amp *= 0.5; px *= 2; py *= 2;
    }
    return Math.min(1, Math.max(0, 0.5 + (sum / norm) * 1.6));
  }
  function voronoi(u, v, px, py, jitter, seed, out) {
    const x = u * px, y = v * py, ix = Math.floor(x), iy = Math.floor(y);
    let f1 = 9, f2 = 9, id = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = mod(ix + i, px), cy = mod(iy + j, py);
      const ox = 0.5 + (hash2(cx, cy, seed) - 0.5) * jitter, oy = 0.5 + (hash2(cx, cy, seed + 7) - 0.5) * jitter;
      const d = Math.hypot(ix + i + ox - x, iy + j + oy - y);
      if (d < f1) { f2 = f1; f1 = d; id = hash2(cx, cy, seed + 13); } else if (d < f2) f2 = d;
    }
    out.f1 = f1; out.f2 = f2; out.id = id;
    return out;
  }
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const ss = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const toSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  const b8 = (x) => Math.round(clamp01(x) * 255);
  function mulberry(a) {
    return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  // random sizes that sum exactly to `total` (tileable layouts)
  function parts(R, total, lo, hi) {
    const out = []; let s = 0;
    while (s < total - lo * 0.5) { const w = lo + (hi - lo) * R(); out.push(w); s += w; }
    const k = total / s; return out.map((w) => w * k);
  }
  const cum = (a) => { const b = [0]; for (const w of a) b.push(b[b.length - 1] + w); return b; };
  const find = (b, x) => { let k = 0; while (k < b.length - 2 && x >= b[k + 1]) k++; return k; };
  const VO = { f1: 0, f2: 0, id: 0 }, VO2 = { f1: 0, f2: 0, id: 0 };

  // Each surface: tile [Tu, Tv] metres; px(u, v, state, o) fills o = {r,g,b (linear), h (metres), rough, mask}.
  const SURF = {
    // Lime wash over lime plaster. Neutral-warm modulation; the material colour gives turmeric / cream / grey.
    // mask = wash flaked off (bare plaster shows).
    wall: {
      tile: [2, 2], bump: 1.0,
      px(u, v, st, o) {
        const m1 = fbm(u, v, 2, 2, 4, 11), m2 = fbm(u, v, 8, 8, 3, 12);
        const wx = (m2 - 0.5) * 0.04;
        voronoi(u + wx, v + wx, 3, 3, 0.9, 13, VO);
        const br = fbm(u, v, 4, 36, 3, 14), fine = gnoise(u * 160, v * 160, 160, 160, 15);
        let lum = 0.9 + 0.13 * (m1 - 0.5) + 0.07 * (VO.id - 0.5) + 0.05 * (m2 - 0.5) + 0.04 * (br - 0.5) + 0.03 * (fine - 0.5);
        const fl = fbm(u, v, 5, 5, 5, 16);
        const bare = ss(0.8, 0.825, fl + 0.12 * (m2 - 0.5));
        voronoi(u + wx * 2, v + wx * 2, 6, 6, 1, 17, VO2);
        const crack = (1 - ss(0.0, 0.035, VO2.f2 - VO2.f1)) * ss(0.64, 0.78, fbm(u, v, 3, 3, 3, 18));
        lum *= 1 - 0.35 * crack;
        o.r = lum; o.g = lum * 0.985; o.b = lum * 0.955;
        o.h = 0.0015 * m2 + 0.0004 * fine + 0.0004 * br - 0.0012 * bare - 0.0008 * crack;
        o.rough = 0.85 + 0.06 * (m2 - 0.5) + 0.05 * bare;
        o.mask = bare;
      },
    },
    // Yin-yang roof tiles: u along the eave (0.25 m pitch: concave channel tile 0.15 m + convex cover tile 0.10 m),
    // v down-slope (courses every 0.10 m, the visible part rises to the lip). mask = where moss and grime collect.
    tile: { tile: [0.5, 0.5], bump: 1.0, aoR: 0.035, ribs: true, px: tilePx },
    tileFlat: { tile: [0.5, 0.5], bump: 1.0, aoR: 0.02, ribs: false, px: tilePx },
    // Sawn planks (recipe sawn-plank-wood): u along the boards (1.2 m tile, one butt joint per board), v across.
    // mask = seams and joints.
    planks: {
      tile: [1.2, 1.0], bump: 1.0,
      setup(R) {
        const w = parts(R, 1.0, 0.13, 0.26), b = cum(w);
        const p = w.map(() => ({ J: R() * 1.2, pith: (R() - 0.5) * 0.4, d: 0.02 + 0.13 * R(), slope: R() - 0.5, tone: 0.86 + 0.24 * R(), S: 0.003 + 0.002 * R() }));
        return { w, b, p };
      },
      px(u, v, st, o) {
        const across = v * 1.0, k = find(st.b, across), W = st.w[k], a = across - st.b[k], P = st.p[k];
        const x = mod(u * 1.2 - P.J, 1.2);
        const fb = fbm(u, v, 2, 3, 3, 31 + k), fr = fbm(u, v, 3, 40, 3, 41);
        const d = P.d + 0.03 * x * P.slope + 0.012 * (fb - 0.5);
        const r = Math.sqrt((a - P.pith) ** 2 + d * d) + 0.0015 * (fr - 0.5);
        const yr = r / P.S;
        let f = yr + 0.45 * gnoise(yr * 0.35 + k * 7.3, 0.5, 65536, 1, 42 + k);
        f -= Math.floor(f);
        const late = ss(0.45, 0.9, f) * (1 - ss(0.9, 0.97, f));
        const seamD = Math.min(a, W - a, x, 1.2 - x);
        const seam = 1 - ss(0.001, 0.0028, seamD);
        const cup = 1 - (2 * a / W - 1) ** 2;
        const fine = gnoise(u * 240, v * 200, 240, 200, 51);
        o.h = 0.0004 * late + 0.0006 * cup + 0.00012 * fine - 0.0025 * seam;
        let lum = P.tone * (1 - 0.28 * late) * (0.95 + 0.1 * (fb - 0.5)) * (0.97 + 0.06 * (fine - 0.5));
        lum *= 1 - 0.6 * seam;
        o.r = lum; o.g = lum * 0.98; o.b = lum * 0.955;
        o.rough = 0.62 + 0.08 * late + 0.25 * seam;
        o.mask = Math.max(seam, 0.35 * (1 - ss(0.0, 0.012, seamD)));
      },
    },
    // Stone slabs in running courses (paving; the quay uses it 1.5× larger). mask = joints and pits.
    stone: {
      tile: [2, 2], bump: 1.0, aoR: 0.02,
      setup(R) {
        const rh = parts(R, 2, 0.28, 0.5), rb = cum(rh);
        const rows = rh.map(() => { const w = parts(R, 2, 0.4, 0.9); return { w, b: cum(w), shift: R() * 2 }; });
        return { rh, rb, rows };
      },
      px(u, v, st, o) {
        const Y = v * 2, k = find(st.rb, Y), ly = Y - st.rb[k], RH = st.rh[k], row = st.rows[k];
        const X = mod(u * 2 + row.shift, 2), j = find(row.b, X), lx = X - row.b[j], SW = row.w[j];
        const warp = (fbm(u, v, 10, 10, 3, 61) - 0.5) * 0.012;
        const e = Math.min(lx, SW - lx, ly, RH - ly) + warp;
        const slab = ss(0.004, 0.014, e);
        const id = hash2(k, j, 62), hw = hash2(k, j, 67);
        const tx = (hash2(k, j, 63) - 0.5) * 0.006, ty = (hash2(k, j, 64) - 0.5) * 0.006;
        const surf = fbm(u, v, 12, 12, 4, 65);
        voronoi(u, v, 40, 40, 1, 66, VO);
        const pit = (1 - ss(0.05, 0.11, VO.f1)) * (VO.id > 0.9 ? 1 : 0) * ss(0.45, 0.65, surf);
        o.h = slab * (0.012 + tx * (lx / SW - 0.5) + ty * (ly / RH - 0.5) + 0.0025 * surf - 0.0012 * pit);
        let lum = 0.8 + 0.3 * (id - 0.5) + 0.12 * (surf - 0.5);
        lum = 0.35 + (lum - 0.35) * slab;
        lum *= 1 - 0.25 * pit;
        o.r = lum * (1 + 0.05 * (hw - 0.5)); o.g = lum; o.b = lum * (1 - 0.05 * (hw - 0.5));
        o.rough = 0.95 + (0.8 + 0.1 * (surf - 0.5) - 0.95) * slab;
        o.mask = clamp01(1 - slab + 0.6 * pit);
      },
    },
    // Grey brick 0.24 × 0.05 m, 10 mm joints, running bond. mask = mortar.
    brick: {
      tile: [1.0, 0.6], bump: 1.0,
      px(u, v, st, o) {
        const Y = v * 0.6, row = Math.floor(Y / 0.06), ly = Y - row * 0.06;
        const X = mod(u * 1.0 + (row % 2) * 0.125, 1.0), col = Math.floor(X / 0.25), lx = X - col * 0.25;
        const warp = (fbm(u, v, 16, 10, 3, 72) - 0.5) * 0.003;
        const e = Math.min(lx - 0.005, 0.245 - lx, ly - 0.005, 0.055 - ly) + warp;
        const b = ss(-0.0005, 0.0025, e);
        const id = hash2(col, row, 71), hue = hash2(col, row, 73);
        const surf = fbm(u, v, 8, 6, 4, 74);
        o.h = b * (0.005 + 0.0015 * surf);
        const lb = 0.72 + 0.24 * (id - 0.5) + 0.1 * (surf - 0.5);
        const lum = 0.95 + (lb - 0.95) * b;
        o.r = lum * (1 + 0.04 * (hue - 0.5) * b); o.g = lum; o.b = lum * (1 - 0.03 * (hue - 0.5) * b);
        o.rough = 0.93 - 0.08 * b;
        o.mask = 1 - b;
      },
    },
    // Bark: u around the trunk (0.6 m), v along (1.2 m); vertical plates and furrows, grey lichen on plates.
    // Real colours (material colour stays white). mask = furrow depth (moss holds there).
    bark: {
      tile: [0.6, 1.2], bump: 1.6, aoR: 0.012,
      px(u, v, st, o) {
        const f1 = fbm(u, v, 10, 6, 5, 81), rid = 1 - Math.abs(2 * f1 - 1);
        const cross = ss(0.25, 0.4, Math.abs(2 * fbm(u, v, 4, 12, 3, 84) - 1));
        const plates = ss(0.35, 0.75, rid) * cross, f2 = fbm(u, v, 20, 12, 3, 82);
        const lich = ss(0.62, 0.7, fbm(u, v, 6, 4, 4, 83)) * plates;
        o.h = 0.012 * plates + 0.003 * f2;
        const k = 0.85 + 0.3 * (f2 - 0.5);
        let r = (0.04 + (0.13 - 0.04) * plates) * k, g = (0.034 + (0.118 - 0.034) * plates) * k, b = (0.028 + (0.1 - 0.028) * plates) * k;
        r += (0.24 - r) * lich * 0.6; g += (0.25 - g) * lich * 0.6; b += (0.2 - b) * lich * 0.6;
        o.r = r; o.g = g; o.b = b;
        o.rough = 0.9 + 0.05 * (1 - plates);
        o.mask = 1 - plates;
      },
    },
    // Brushed brass: grooves along u, tarnish patches (darker, browner, rougher). Tile 0.1 m.
    brushed: {
      tile: [0.1, 0.1], bump: 1.0,
      px(u, v, st, o) {
        const g = gnoise(u * 2, v * 96, 2, 96, 91), g2 = gnoise(u * 4, v * 192, 4, 192, 92);
        const tar = ss(0.5, 0.78, fbm(u, v, 2, 2, 4, 93));
        const lum = (1 - 0.32 * tar) * (0.97 + 0.06 * (g - 0.5));
        o.r = lum; o.g = lum * (1 - 0.05 * tar); o.b = lum * (1 - 0.12 * tar);
        o.h = 0.00002 * (g + 0.5 * g2);
        o.rough = 0.3 + 0.06 * (g - 0.5) + 0.25 * tar;
        o.mask = tar;
      },
    },
  };

  function tilePx(u, v, st, o) {
    const ribs = this.ribs;
    const wob = (fbm(u, v, 2, 4, 3, 21) - 0.5) * 0.04;
    const su = u * 2 + wob, ip = Math.floor(su), s = su - ip;
    const type = s < 0.6 ? 0 : 1;
    const tid = mod(ip, 2) * 2 + type;
    const cv = v * 5 + 0.12 * (hash2(tid, mod(Math.floor(v * 5), 5), 22) - 0.5);
    const ic = Math.floor(cv), t = cv - ic;
    const tileId = hash2(tid, mod(ic, 5), 23);
    let h, chan = 0, foot = 0;
    if (ribs) {
      if (type === 0) { const x = (s - 0.3) / 0.3; h = 0.022 * x * x; chan = 1 - ss(0.3, 0.8, Math.abs(x)); }
      else { const x = (s - 0.8) / 0.2; h = 0.022 + 0.032 * Math.sqrt(Math.max(0, 1 - x * x)); foot = ss(0.7, 0.98, Math.abs(x)); }
    } else { h = 0; chan = 0.5; }
    h += 0.006 * t + 0.0015 * (tileId - 0.5) - 0.003 * ss(0.9, 1.0, t);
    h += 0.0006 * fbm(u, v, 16, 16, 3, 25);
    const fineN = gnoise(u * 120, v * 120, 120, 120, 24);
    const lip = 1 - ss(0.0, 0.25, t);
    const mott = fbm(u, v, 4, 4, 4, 26);
    let lum = 0.8 + 0.14 * (tileId - 0.5) + 0.14 * (mott - 0.5) + 0.05 * (fineN - 0.5);
    lum *= (1 - 0.06 * lip) * (1 + 0.05 * ss(0.85, 0.98, t)) * (type === 1 ? 1.04 : 0.97);
    o.r = lum; o.g = lum * 0.97; o.b = lum * 0.93;
    o.h = h;
    o.rough = 0.82 + 0.1 * (mott - 0.5) - 0.08 * chan;
    const streak = fbm(u, v, 24, 2, 3, 27);
    o.mask = clamp01((0.55 * chan * (0.5 + 0.5 * lip) + 0.7 * foot + 0.45 * lip) * (0.6 + 0.8 * streak));
  }

  // Generator: yields every few rows so a caller can slice the work; returns RGBA8 buffers.
  function* bakeGen(name, size, seed) {
    const S = SURF[name];
    const [Tu, Tv] = S.tile;
    const st = S.setup ? S.setup(mulberry((seed * 7919) ^ (name.length * 131 + name.charCodeAt(0)))) : {};
    const n = size * size;
    const alb = new Float32Array(n * 3), H = new Float32Array(n), Rg = new Float32Array(n), M = new Float32Array(n);
    const o = { r: 0, g: 0, b: 0, h: 0, rough: 0.8, mask: 0 };
    const px = S.px;
    for (let y = 0; y < size; y++) {
      const v = (y + 0.5) / size;
      for (let x = 0; x < size; x++) {
        px.call(S, (x + 0.5) / size, v, st, o);
        const i = y * size + x;
        alb[i * 3] = o.r; alb[i * 3 + 1] = o.g; alb[i * 3 + 2] = o.b;
        H[i] = o.h; Rg[i] = o.rough; M[i] = o.mask;
      }
      if ((y & 3) === 3) yield;
    }
    let hmin = Infinity, hmax = -Infinity;
    for (let i = 0; i < n; i++) { if (H[i] < hmin) hmin = H[i]; if (H[i] > hmax) hmax = H[i]; }
    const hr = Math.max(1e-7, hmax - hmin);
    // cavity AO: blur(height) − height
    const r = Math.max(1, Math.min(size >> 3, Math.round((S.aoR || 0.006) / (Tu / size))));
    let a = Float32Array.from(H), b = new Float32Array(n);
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < size; y++) {
        let s = 0; for (let k = -r; k <= r; k++) s += a[y * size + mod(k, size)];
        for (let x = 0; x < size; x++) { b[y * size + x] = s / (2 * r + 1); s += a[y * size + mod(x + r + 1, size)] - a[y * size + mod(x - r, size)]; }
      }
      for (let x = 0; x < size; x++) {
        let s = 0; for (let k = -r; k <= r; k++) s += b[mod(k, size) * size + x];
        for (let y = 0; y < size; y++) { a[y * size + x] = s / (2 * r + 1); s += b[mod(y + r + 1, size) * size + x] - b[mod(y - r, size) * size + x]; }
      }
      yield;
    }
    const A = new Uint8Array(n * 4), O = new Uint8Array(n * 4), N = new Uint8Array(n * 4);
    const tx = Tu / size, ty = Tv / size, k = S.bump || 1;
    const Hh = (x, y) => H[mod(y, size) * size + mod(x, size)];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        A[i * 4] = b8(toSrgb(alb[i * 3])); A[i * 4 + 1] = b8(toSrgb(alb[i * 3 + 1])); A[i * 4 + 2] = b8(toSrgb(alb[i * 3 + 2]));
        A[i * 4 + 3] = b8((H[i] - hmin) / hr);
        const cav = clamp01((a[i] - H[i]) / (0.2 * hr));
        O[i * 4] = b8(1 - 0.55 * cav); O[i * 4 + 1] = b8(Math.max(0.03, Rg[i])); O[i * 4 + 2] = b8(M[i]); O[i * 4 + 3] = 255;
        const gx = (Hh(x + 1, y) - Hh(x - 1, y)) * 0.5 + (Hh(x + 1, y + 1) + Hh(x + 1, y - 1) - Hh(x - 1, y + 1) - Hh(x - 1, y - 1)) * 0.25;
        const gy = (Hh(x, y + 1) - Hh(x, y - 1)) * 0.5 + (Hh(x + 1, y + 1) + Hh(x - 1, y + 1) - Hh(x + 1, y - 1) - Hh(x - 1, y - 1)) * 0.25;
        const nx = (-gx / (2 * tx)) * k, ny = (-gy / (2 * ty)) * k, l = Math.hypot(nx, ny, 1);
        N[i * 4] = b8(nx / l * 0.5 + 0.5); N[i * 4 + 1] = b8(ny / l * 0.5 + 0.5); N[i * 4 + 2] = b8(1 / l * 0.5 + 0.5); N[i * 4 + 3] = 255;
      }
      if ((y & 7) === 7) yield;
    }
    return { name, size, A, O, N, hrange: hr };
  }
  return { bakeGen, tiles: Object.fromEntries(Object.entries(SURF).map(([k, s]) => [k, s.tile])) };
}

function workerMain() {
  /* global self, LIB */
  self.onmessage = (e) => {
    const { id, name, size, seed } = e.data;
    try {
      const t0 = performance.now();
      const g = LIB.bakeGen(name, size, seed);
      let r = g.next();
      while (!r.done) r = g.next();
      const res = r.value;
      self.postMessage({ id, ok: true, ms: performance.now() - t0, ...res }, [res.A.buffer, res.O.buffer, res.N.buffer]);
    } catch (err) {
      self.postMessage({ id, ok: false, error: String(err && err.message || err) });
    }
  };
}

// ------------------------------------------------------------------------------------------------------------------
// Shader patch pieces (Three.js r170 chunks; every replace is verified).
// ------------------------------------------------------------------------------------------------------------------
const VERT_HEAD = /* glsl */`
varying vec3 vWPos;
varying vec3 vWNrm;
`;
const VERT_BODY_N = /* glsl */`
{
  vec4 tbWp = vec4(transformed, 1.0);
  vec3 tbN = objectNormal;
  #ifdef USE_INSTANCING
    tbWp = instanceMatrix * tbWp;
    tbN = mat3(instanceMatrix) * tbN;
  #endif
  tbWp = modelMatrix * tbWp;
  vWPos = tbWp.xyz;
  vWNrm = normalize(mat3(modelMatrix) * tbN);
}
`;
const VERT_BODY = /* glsl */`
{
  vec4 tbWp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    tbWp = instanceMatrix * tbWp;
  #endif
  vWPos = (modelMatrix * tbWp).xyz;
  vWNrm = vec3(0.0, 1.0, 0.0);
}
`;
const FRAG_HEAD = /* glsl */`
uniform float uWet;
varying vec3 vWPos;
varying vec3 vWNrm;
// environment reflection gain set by the surface body (wetness raises it); env diffuse is dropped (the hemisphere light
// already carries the ambient, so the env map only adds reflections and never relights the scene)
float tbEnvK = 1.0;
float tbEnvIrr = 0.0;
float tbHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
// Lattice noise read from a small code-made 3D texture (NOISE_N³, RGBA8): one texel holds the lattice values of the cell
// corners (0,0) (1,0) (0,1) (1,1) in xy, so two texelFetches give the eight corners and the blend stays in float (a
// filtered fetch blends with 8-bit weights, which would step in the moss bump's derivatives). The earlier hash version
// cost 32 hashes per tbFbm call, about 100 calls over 18 programs: 70–80 % of the D3D11 compile time of the three
// expensive materials measured (see CHANGELOG, round 10).
uniform highp sampler3D uTbLattice;
float tbNoise(vec3 x) {
  ivec3 i = ivec3(floor(x)); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  vec4 v = mix(texelFetch(uTbLattice, i & 63, 0), texelFetch(uTbLattice, (i + ivec3(0, 0, 1)) & 63, 0), f.z);
  vec2 w = mix(v.xz, v.yw, f.x);
  return mix(w.x, w.y, f.y);
}
// The same noise from the shader hash, for single calls that pick a discrete value (a jar's colour): there a different
// value changes which jar is green, so it must not move with the lattice.
float tbNoiseHash(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(tbHash(i), tbHash(i + vec3(1, 0, 0)), f.x), mix(tbHash(i + vec3(0, 1, 0)), tbHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(tbHash(i + vec3(0, 0, 1)), tbHash(i + vec3(1, 0, 1)), f.x), mix(tbHash(i + vec3(0, 1, 1)), tbHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float tbFbm(vec3 p) { float s = 0.0, a = 0.5; for (int k = 0; k < 4; k++) { s += a * tbNoise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s / 0.9375; }
// analytic box filter of a pulse on [a, b] inside each unit period, over footprint w (closeup.md §7)
float tbPulseI(float x, float a, float b) { return floor(x) * (b - a) + clamp(fract(x) - a, 0.0, b - a); }
float tbPulse(float x, float a, float b, float w) { w = max(w, 1e-4); return (tbPulseI(x + 0.5 * w, a, b) - tbPulseI(x - 0.5 * w, a, b)) / w; }
`;
// Common start of the surface body: height from the albedo alpha, cause mask from ORM blue, geometric normal,
// macro variation in world space (against visible tiling).
const BODY_START = /* glsl */`
float tbH = 0.5;
vec3 tbTex = vec3(1.0);
#ifdef USE_MAP
  vec4 tbMapS = texture2D(map, vMapUv); tbH = tbMapS.a; tbTex = tbMapS.rgb;
#endif
float tbMask = 0.0;
#ifdef USE_ROUGHNESSMAP
  tbMask = texture2D(roughnessMap, vRoughnessMapUv).b;
#endif
vec3 tbGN = normalize(vNormal);
#ifdef DOUBLE_SIDED
  tbGN *= faceDirection;
#endif
vec3 tbWN = normalize(vWNrm);
diffuseColor.rgb *= 0.92 + 0.16 * tbFbm(vWPos * 0.37 + 3.1);
`;
// Wetness after Lagarde (weathering.md §6): porous surfaces darken and lose roughness; faces open to the sky get wet,
// vertical faces only in streaks (`side`); puddles fill low height on near-flat faces.
// The film's roughness varies in metre-scale patches (`rough` ± 0.06), so the sheen is broken, not a plastic coat.
// A wet surface only reads as wet when it has something to reflect: tbEnvK raises the night env map's reflection
// from `dryEnv` to 1 with the water (the env carries the lit shop row and the far bank, see nightEnv()).
// Puddles: zones from a noise mask in world metres, filled from the lowest height up (joints first), near-flat
// normal, roughness `puddleRough`, a dark damp band at the edge.
function wetGLSL({ porous = 0.7, side = 0.2, rough = 0.42, puddle = 0, dryEnv = 0.3, puddleRough = 0.14 } = {}) {
  const f = (x) => Number(x).toFixed(4);
  return /* glsl */`
{
  float up = smoothstep(0.25, 0.9, tbWN.y);
  float streak = smoothstep(0.35, 0.75, tbFbm(vec3((vWPos.x + vWPos.z) * 5.0, vWPos.y * 0.35, 1.0)));
  float w = uWet * clamp(up + ${f(side)} * (1.0 - up) * step(-0.3, tbWN.y) * streak, 0.0, 1.0);
  float film = ${f(rough)} + 0.12 * (tbFbm(vWPos * vec3(0.8, 0.3, 0.8) + 11.0) - 0.5);
  diffuseColor.rgb *= 1.0 - ${f(porous)} * 0.45 * w;
  roughnessFactor = mix(roughnessFactor, min(roughnessFactor, film), w);
  normal = normalize(mix(normal, tbGN, 0.5 * w));
  tbEnvK = mix(${f(dryEnv)}, 1.0, w);
  ${puddle > 0 ? `
  float pz = uWet * smoothstep(0.75, 0.95, tbWN.y) * ${f(puddle)};
  float patchP = smoothstep(0.34, 0.56, tbFbm(vWPos * vec3(0.33, 0.0, 0.33) + 7.0));
  float lvl = tbH - 0.5 * patchP;
  float pd = pz * smoothstep(0.56, 0.42, lvl);
  float rim = pz * smoothstep(0.68, 0.56, lvl) * (1.0 - pd);
  diffuseColor.rgb *= 1.0 - 0.4 * pd - 0.15 * rim;
  roughnessFactor = mix(roughnessFactor, ${f(puddleRough)} + 0.06 * (1.0 - pd), max(pd, 0.0));
  normal = normalize(mix(normal, tbGN, pd));` : ''}
}
`;
}

// ------------------------------------------------------------------------------------------------------------------
export async function createMaterials(ctx = {}) {
  const THREE = ctx.THREE;
  if (!THREE) throw new Error('materials: ctx.THREE missing');
  const q = ['low', 'med', 'high'].includes(ctx.q) ? ctx.q : 'med';
  const seed = Number.isFinite(ctx.seed) ? ctx.seed : 11;
  const renderer = ctx.renderer;
  const aniso = renderer?.capabilities?.getMaxAnisotropy ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
  const SIZES = {
    low: { wall: 256, tile: 256, tileFlat: 256, planks: 256, stone: 256, brick: 256, bark: 256, brushed: 128, canvas: 0.5 },
    med: { wall: 512, tile: 512, tileFlat: 512, planks: 512, stone: 512, brick: 512, bark: 256, brushed: 256, canvas: 1 },
    high: { wall: 1024, tile: 1024, tileFlat: 1024, planks: 1024, stone: 1024, brick: 512, bark: 512, brushed: 256, canvas: 1 },
  }[q];
  const PREVIEW = 128;
  const lib = bakeLib();

  const rainParam = ctx.params?.get?.('rain');
  const shared = { uWet: { value: rainParam === '0' ? 0 : 1 }, uTbLattice: { value: null } };
  let wetTarget = shared.uWet.value, wetRaf = 0, wetLast = 0;

  const cache = new Map();         // key → material
  const sets = new Map();          // bake name → set
  const canvasTex = [];            // { tex, bytes }
  const allTextures = new Set();   // every texture we created (for dispose)
  const patchErrors = [];
  const pbrWarnings = [];
  const stats = { bakes: 0, bakeMsTotal: 0, bakeMsMax: 0, mainSliceMaxMs: 0, worker: false, errors: [] };
  let disposed = false;

  const lin = (hex) => new THREE.Color(hex);  // sRGB hex / number → linear Color (ColorManagement)

  // ---------- Noise lattice (FRAG_HEAD tbNoise) ----------
  // 64³ cells; the cell texture index t stands for lattice cell t (t < 32) or t − 64, so cells −32..31 carry the same
  // values the shader hash had and the texture repeats every 64 cells.
  const NOISE_N = 64;
  function noiseLattice() {
    const N = NOISE_N, h = new Float32Array(N * N * N), fr = (v) => v - Math.floor(v);
    for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, o++) {
      const c = (t) => (t < N / 2 ? t : t - N);
      let a = fr(c(x) * 0.1031), b = fr(c(y) * 0.1030), d = fr(c(z) * 0.0973);
      const k = a * (b + 33.33) + b * (a + 33.33) + d * (d + 33.33);
      a += k; b += k; d += k;
      h[o] = fr((a + b) * d);
    }
    const D = new Uint8Array(N * N * N * 4), at = (x, y, z) => h[((z & 63) * N + (y & 63)) * N + (x & 63)];
    for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, o += 4) {
      D[o] = at(x, y, z) * 255 + 0.5; D[o + 1] = at(x + 1, y, z) * 255 + 0.5; D[o + 2] = at(x, y + 1, z) * 255 + 0.5; D[o + 3] = at(x + 1, y + 1, z) * 255 + 0.5;
    }
    const t = new THREE.Data3DTexture(D, N, N, N);
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
    t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.unpackAlignment = 1; t.needsUpdate = true;
    allTextures.add(t);
    noiseBytes = D.length;
    return t;
  }
  let noiseBytes = 0;

  // ---------- PBR sanity (subset of physical-values.js checkPBR) ----------
  function checkPBR(name, color, metalness, roughness) {
    const lum = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
    if (metalness > 0.05 && metalness < 0.95) pbrWarnings.push(`${name}: half metal ${metalness}`);
    if (metalness >= 0.95 && lum < 0.45) pbrWarnings.push(`${name}: metal F0 luminance ${lum.toFixed(3)} < 0.45`);
    if (metalness <= 0.05 && lum < 0.02) pbrWarnings.push(`${name}: albedo ${lum.toFixed(3)} darker than charcoal`);
    if (metalness <= 0.05 && lum > 0.9) pbrWarnings.push(`${name}: albedo ${lum.toFixed(3)} brighter than snow`);
    if (roughness < 0.02) pbrWarnings.push(`${name}: roughness ${roughness} < 0.02`);
  }

  // ---------- Textures ----------
  function dataTex(data, size, srgb) {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    allTextures.add(t);
    return t;
  }
  function placeholder() {
    const n = 4 * 4;
    const A = new Uint8Array(n * 4), O = new Uint8Array(n * 4), N = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      A.set([225, 225, 225, 128], i * 4); O.set([255, 210, 0, 255], i * 4); N.set([128, 128, 255, 255], i * 4);
    }
    return { size: 4, A, O, N, hrange: 0 };
  }
  function getSet(name) {
    let s = sets.get(name);
    if (s) return s;
    s = { name, tile: lib.tiles[name], users: [], tex: null, size: 0, bytes: 0, state: 'pending' };
    setTextures(s, placeholder());
    sets.set(name, s);
    if (started) queueBake(name);
    return s;
  }
  function setTextures(s, res) {
    const old = s.tex;
    s.tex = { A: dataTex(res.A, res.size, true), O: dataTex(res.O, res.size, false), N: dataTex(res.N, res.size, false) };
    s.size = res.size;
    s.bytes = res.size * res.size * 4 * 3 * (4 / 3);
    for (const u of s.users) applySet(s, u);
    if (old) for (const t of Object.values(old)) { t.dispose(); allTextures.delete(t); }
  }
  function applySet(s, user) {
    const rx = 1 / (s.tile[0] * user.scale), ry = 1 / (s.tile[1] * user.scale);
    const slots = [['map', 'A'], ['roughnessMap', 'O'], ['aoMap', 'O'], ['normalMap', 'N']];
    for (const [slot, k] of slots) {
      if (user.skip && user.skip.includes(slot)) continue;
      const c = s.tex[k].clone();
      c.repeat.set(rx, ry);
      c.needsUpdate = true;
      allTextures.add(c);
      const prev = user.mat[slot];
      user.mat[slot] = c;
      if (prev) { prev.dispose(); allTextures.delete(prev); }
    }
  }
  function useSet(mat, name, scale = 1, skip = null) {
    const s = getSet(name);
    const user = { mat, scale, skip };
    s.users.push(user);
    applySet(s, user);
    return s;
  }

  // ---------- Bake queue (worker, or time-sliced main thread) ----------
  let worker = null, jobId = 0, started = false;
  const jobs = new Map();
  const queue = [];
  try {
    const src = `const LIB = (${bakeLib.toString()})();\n(${workerMain.toString()})();`;
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.onmessage = (e) => { const j = jobs.get(e.data.id); if (j) { jobs.delete(e.data.id); j(e.data); } };
    worker.onerror = (e) => { stats.errors.push('worker: ' + (e.message || 'error')); console.warn('materials: worker failed, baking on the main thread'); worker?.terminate(); worker = null; for (const [id, j] of jobs) { jobs.delete(id); j(null); } };
    stats.worker = true;
  } catch (err) {
    worker = null;
  }
  const nextFrame = () => new Promise((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 16)));
  async function bakeMain(name, size) {
    const g = lib.bakeGen(name, size, seed);
    const t0 = performance.now();
    let r;
    for (;;) {
      const s0 = performance.now();
      do { r = g.next(); } while (!r.done && performance.now() - s0 < 8);
      stats.mainSliceMaxMs = Math.max(stats.mainSliceMaxMs, performance.now() - s0);
      if (r.done) break;
      await nextFrame();
      if (disposed) return null;
    }
    return { ...r.value, ms: performance.now() - t0, ok: true };
  }
  function bake(name, size) {
    if (worker) {
      return new Promise((resolve) => {
        const id = ++jobId;
        jobs.set(id, (d) => resolve(d && d.ok ? d : null));
        worker.postMessage({ id, name, size, seed });
      }).then((d) => d || bakeMain(name, size));
    }
    return bakeMain(name, size);
  }
  // one upload per frame: each set swap is a few texture uploads (keeps the longest frame short)
  let uploadChain = Promise.resolve();
  function deliver(name, res) {
    uploadChain = uploadChain.then(async () => {
      if (disposed || !res) return;
      const s = sets.get(name);
      if (!s || res.size <= s.size) return;
      const t0 = performance.now();
      setTextures(s, res);
      s.state = res.size >= SIZES[name] ? 'done' : 'preview';
      stats.mainSliceMaxMs = Math.max(stats.mainSliceMaxMs, performance.now() - t0);
      stats.bakes++; stats.bakeMsTotal += res.ms || 0; stats.bakeMsMax = Math.max(stats.bakeMsMax, res.ms || 0);
      await nextFrame();
    });
    return uploadChain;
  }
  const previewDone = new Map();
  function queueBake(name) {
    const full = SIZES[name] || 256;
    const pv = Math.min(PREVIEW, full);
    const p1 = bake(name, pv).then((r) => deliver(name, r));
    previewDone.set(name, p1);
    queue.push(p1.then(() => (full > pv ? bake(name, full).then((r) => deliver(name, r)) : null)));
  }

  // ---------- Canvas textures (fascia, boat eye, ledger paper, leaves) ----------
  function makeCanvas(w, h) {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
  }
  function canvasTexture(cv, srgb = true) {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    allTextures.add(t);
    canvasTex.push({ tex: t, bytes: cv.width * cv.height * 4 * (4 / 3) });
    return t;
  }
  function rngFrom(k) {
    let a = (seed * 2654435761 + k * 97) | 0;
    return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const CS = SIZES.canvas;
  const canvasCache = {};

  // Red lacquer fascia with gold: 1.2 m × 0.4 m per repeat; gold also goes into a metalness mask.
  function fasciaCanvases() {
    if (canvasCache.fascia) return canvasCache.fascia;
    const W = Math.round(1024 * CS), H = Math.round(344 * CS), R = rngFrom(5);
    const col = makeCanvas(W, H), msk = makeCanvas(W, H);
    const g = col.getContext('2d'), m = msk.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#8e1c12'); gr.addColorStop(0.5, '#ad2a1b'); gr.addColorStop(1, '#801910');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    m.fillStyle = '#000'; m.fillRect(0, 0, W, H);
    const both = (fn) => { g.save(); m.save(); fn(g, '#ebc56e'); fn(m, '#fff'); g.restore(); m.restore(); };
    const sx = W / 1024, sy = H / 344;
    both((c, gold) => {
      c.fillStyle = gold;
      // gilt bands thick enough to read at 15-20 m (about 2.5 cm), each with a thin inner line
      c.fillRect(0, 8 * sy, W, 22 * sy); c.fillRect(0, H - 30 * sy, W, 22 * sy);
      c.fillRect(0, 40 * sy, W, 5 * sy); c.fillRect(0, H - 45 * sy, W, 5 * sy);
      c.strokeStyle = gold; c.lineCap = 'round';
      for (let k = 0; k < 4; k++) {
        const cx = (128 + 256 * k) * sx, cy = H / 2;
        // medallion: ring + square key-fret spiral
        c.lineWidth = 6 * sx; c.beginPath(); c.arc(cx, cy, 82 * sy, 0, Math.PI * 2); c.stroke();
        c.lineWidth = 2.5 * sx; c.beginPath(); c.arc(cx, cy, 70 * sy, 0, Math.PI * 2); c.stroke();
        c.lineWidth = 5 * sx; c.beginPath();
        let x = cx, y = cy, step = 9 * sy, dir = 0;
        c.moveTo(x, y);
        for (let i = 1; i < 12; i++) {
          const len = step * i; const dx = [1, 0, -1, 0][dir], dy = [0, 1, 0, -1][dir];
          x += dx * len; y += dy * len; c.lineTo(x, y); dir = (dir + 1) % 4;
        }
        c.stroke();
        // cloud scrolls between medallions
        const mx = (256 * k + 256) * sx;
        for (const s of [-1, 1]) {
          c.lineWidth = 4 * sx; c.beginPath();
          const bx = mx + s * 30 * sx, by = cy + s * 18 * sy;
          c.arc(bx, by, 16 * sy, 0, Math.PI * 1.6); c.stroke();
          c.beginPath(); c.moveTo(bx - s * 6 * sx, by - s * 14 * sy);
          c.bezierCurveTo(bx - s * 30 * sx, by - s * 44 * sy, bx - s * 70 * sx, by - s * 10 * sy, bx - s * 86 * sx, by - s * 30 * sy);
          c.stroke();
        }
      }
    });
    // age: gold worn off in flecks (red shows), grime streaks from the top edge, faded patches
    for (let i = 0; i < 900 * CS; i++) {
      const x = R() * W, y = R() * H, r = (0.6 + R() * 2.2) * sx;
      g.fillStyle = `rgba(150,34,22,${0.5 + R() * 0.5})`; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill();
      m.fillStyle = '#000'; m.beginPath(); m.arc(x, y, r, 0, 6.283); m.fill();
    }
    for (let i = 0; i < 60; i++) {
      const x = R() * W, w = (4 + R() * 18) * sx, l = H * (0.2 + R() * 0.7);
      const gg = g.createLinearGradient(0, 0, 0, l); gg.addColorStop(0, 'rgba(20,10,8,0.35)'); gg.addColorStop(1, 'rgba(20,10,8,0)');
      g.fillStyle = gg; g.fillRect(x, 0, w, l);
    }
    canvasCache.fascia = { col: canvasTexture(col, true), msk: canvasTexture(msk, false) };
    return canvasCache.fascia;
  }
  // Painted bow eye on a 0..1 decal (white almond, black iris, red rim, brow).
  function eyeCanvas() {
    if (canvasCache.eye) return canvasCache.eye;
    const W = 256, H = 128, c = makeCanvas(W, H), g = c.getContext('2d');
    g.clearRect(0, 0, W, H);
    const almond = (sc) => { g.beginPath(); g.moveTo(W * (0.5 - 0.42 * sc), H * 0.55); g.quadraticCurveTo(W * 0.5, H * (0.55 - 0.62 * sc), W * (0.5 + 0.42 * sc), H * 0.55); g.quadraticCurveTo(W * 0.5, H * (0.55 + 0.5 * sc), W * (0.5 - 0.42 * sc), H * 0.55); g.closePath(); };
    // red almond rim, a bright white disc, a round black pupil and a catch-light (the bow eye must read at night)
    almond(1.0); g.fillStyle = '#c42a1e'; g.fill();
    almond(0.86); g.fillStyle = '#f4f0e6'; g.fill();
    g.save(); almond(0.86); g.clip();
    g.fillStyle = '#f8f5ee'; g.beginPath(); g.arc(W * 0.52, H * 0.53, H * 0.36, 0, 6.283); g.fill();
    g.fillStyle = '#0e0e0e'; g.beginPath(); g.arc(W * 0.53, H * 0.53, H * 0.22, 0, 6.283); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(W * 0.565, H * 0.46, H * 0.055, 0, 6.283); g.fill();
    g.restore();
    g.strokeStyle = '#b5261c'; g.lineWidth = 9; g.lineCap = 'round';
    g.beginPath(); g.moveTo(W * 0.14, H * 0.2); g.quadraticCurveTo(W * 0.5, H * -0.02, W * 0.86, H * 0.18); g.stroke();
    // paint wear
    const R = rngFrom(9);
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(0,0,0,${0.3 + R() * 0.6})`; g.beginPath(); g.arc(R() * W, R() * H, 0.8 + R() * 2.4, 0, 6.283); g.fill(); }
    g.globalCompositeOperation = 'source-over';
    canvasCache.eye = canvasTexture(c, true);
    canvasCache.eye.wrapS = canvasCache.eye.wrapT = THREE.ClampToEdgeWrapping;
    return canvasCache.eye;
  }
  // Ledger paper: 0.3 m per repeat, aged cream, blue-grey rules every 8 mm, two red columns, ink handwriting.
  function paperCanvas(ruled) {
    const key = 'paper' + (ruled ? 1 : 0);
    if (canvasCache[key]) return canvasCache[key];
    const W = Math.round(512 * CS), c = makeCanvas(W, W), g = c.getContext('2d'), R = rngFrom(ruled ? 13 : 14);
    g.fillStyle = '#e6dcc2'; g.fillRect(0, 0, W, W);
    for (let i = 0; i < 2600 * CS; i++) { g.fillStyle = R() < 0.5 ? 'rgba(160,140,100,0.08)' : 'rgba(255,250,235,0.1)'; g.fillRect(R() * W, R() * W, 1 + R() * 3, 1); }
    for (let i = 0; i < 14; i++) { const x = R() * W, y = R() * W, r = W * (0.04 + R() * 0.12); const gg = g.createRadialGradient(x, y, 0, x, y, r); gg.addColorStop(0, 'rgba(170,130,70,0.12)'); gg.addColorStop(1, 'rgba(170,130,70,0)'); g.fillStyle = gg; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
    if (ruled) {
      const pxm = W / 0.3, rule = 0.008 * pxm;
      g.strokeStyle = 'rgba(90,110,140,0.45)'; g.lineWidth = Math.max(1, W / 512);
      for (let y = rule / 2; y < W; y += rule) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
      g.strokeStyle = 'rgba(170,50,40,0.55)';
      for (const x of [0.04, 0.22]) { g.beginPath(); g.moveTo(x * pxm, 0); g.lineTo(x * pxm, W); g.stroke(); }
      g.strokeStyle = 'rgba(35,28,22,0.85)'; g.lineWidth = Math.max(1, 1.4 * W / 512); g.lineCap = 'round';
      for (let y = rule / 2; y < W - rule; y += rule) {
        if (R() < 0.2) continue;
        let x = 0.05 * pxm + R() * 6;
        const end = (R() < 0.3 ? 0.13 : 0.2) * pxm;
        g.beginPath(); g.moveTo(x, y + rule * 0.75);
        while (x < end) {
          const wl = 6 + R() * 20;
          for (let k = 0; k < wl; k += 2.2) { x += 2.2; g.lineTo(x, y + rule * (0.75 - 0.5 * Math.abs(Math.sin(x * 0.9 + R())) * (R() < 0.15 ? 1.3 : 0.8))); }
          x += 4 + R() * 5; g.moveTo(x, y + rule * 0.75);
        }
        g.stroke();
        // figures in the right column
        g.beginPath(); let fx = 0.235 * pxm; g.moveTo(fx, y + rule * 0.75);
        for (let k = 0; k < 7 + R() * 8; k++) { fx += 3; g.lineTo(fx, y + rule * (0.25 + 0.5 * R())); }
        g.stroke();
      }
    }
    canvasCache[key] = canvasTexture(c, true);
    return canvasCache[key];
  }
  // Foreground leaf card (0..1 UV): dark leaves on a twig, optional bougainvillea bracts.
  function leafCanvas(flowers) {
    const key = 'leaf' + (flowers ? 1 : 0);
    if (canvasCache[key]) return canvasCache[key];
    const W = Math.round(512 * CS), c = makeCanvas(W, W), g = c.getContext('2d'), R = rngFrom(flowers ? 21 : 22);
    g.clearRect(0, 0, W, W);
    g.strokeStyle = '#2a2018'; g.lineWidth = W * 0.012; g.lineCap = 'round';
    const twig = [];
    g.beginPath(); g.moveTo(W * 0.02, W * 0.95);
    for (let i = 1; i <= 8; i++) { const x = W * (0.02 + 0.11 * i), y = W * (0.95 - 0.1 * i + 0.05 * Math.sin(i * 1.7)); twig.push([x, y]); g.lineTo(x, y); }
    g.stroke();
    const greens = ['#18261a', '#1f3320', '#2a4224', '#1b2c16', '#33502a'];
    for (let i = 0; i < 70; i++) {
      const [bx, by] = twig[Math.floor(R() * twig.length)];
      const a = R() * Math.PI * 2, L = W * (0.07 + R() * 0.08), Wd = L * (0.35 + R() * 0.15);
      const x = bx + Math.cos(a) * L * 0.6, y = by + Math.sin(a) * L * 0.6;
      g.save(); g.translate(x, y); g.rotate(a);
      g.fillStyle = greens[Math.floor(R() * greens.length)];
      g.beginPath(); g.moveTo(-L / 2, 0); g.quadraticCurveTo(0, -Wd, L / 2, 0); g.quadraticCurveTo(0, Wd, -L / 2, 0); g.fill();
      g.strokeStyle = 'rgba(90,120,70,0.5)'; g.lineWidth = Math.max(1, W / 400); g.beginPath(); g.moveTo(-L / 2, 0); g.lineTo(L / 2, 0); g.stroke();
      g.restore();
    }
    if (flowers) {
      for (let i = 0; i < 26; i++) {
        const [bx, by] = twig[Math.floor(R() * twig.length)];
        const x = bx + (R() - 0.5) * W * 0.18, y = by + (R() - 0.5) * W * 0.18;
        for (let p = 0; p < 3; p++) {
          const a = p * 2.094 + R() * 0.4, r = W * (0.018 + R() * 0.01);
          g.fillStyle = R() < 0.5 ? '#a8215f' : '#c2337a';
          g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8, r, r * 0.75, a, 0, 6.283); g.fill();
        }
      }
    }
    canvasCache[key] = canvasTexture(c, true);
    canvasCache[key].wrapS = canvasCache[key].wrapT = THREE.ClampToEdgeWrapping;
    return canvasCache[key];
  }

  // ---------- Night environment (reflections only) ----------
  // Equirect half-float map in world directions (three's equirectUv: u = atan(z, x), v = asin(y)), computed in code:
  // the sky (same values as main's night sky), the lit shop row toward −z (warm walls, open shop fronts, upper windows,
  // lantern blobs at 2-4 scene-linear), the far bank toward +z (a dim band, window dots, the pink café sign). Wet
  // paving seen from the quay mirrors the row at 5-20° elevation, so the band sits there. Only materials that ask for
  // it get it, and only as reflection (tbEnvIrr = 0).
  let envTex = null, envStreet = null, envBytes = 0;
  const envUsers = new Set();
  // street = true: the copy the wet ground reflects. Each open shop front and lantern is stretched into a vertical
  // column of light (the warm smears of a wet street at night): the ground sees the row at 5-30° above the horizon,
  // where the plain env holds only the dim wall band. The env is direction-only, so a column in azimuth lands on the
  // ground as a line running away from the camera, which reads on screen as a vertical streak.
  function nightEnv(street = false) {
    if (!street && envTex) return envTex;
    if (street && envStreet) return envStreet;
    const W = q === 'high' ? 512 : 256, H = W / 2, R = rngFrom(31), DEG = Math.PI / 180;
    const blobs = [];
    const LC = [[1, 0.2, 0.1, 2.6], [1, 0.3, 0.12, 2.2], [1, 0.78, 0.5, 3.2], [1, 0.55, 0.22, 2.6], [1, 0.42, 0.16, 2.0]];
    for (let i = 0; i < 64; i++) {
      const c = LC[Math.floor(R() * LC.length)];
      blobs.push({ th: -Math.PI * (0.06 + 0.88 * R()), el: (12 + 22 * R()) * DEG, r: (1.0 + 1.3 * R()) * DEG, c });
    }
    for (let i = 0; i < 40; i++) blobs.push({ th: Math.PI * (0.55 + 0.4 * R()), el: (0.6 + 2.4 * R()) * DEG, r: 0.35 * DEG, c: [1, 0.62, 0.3, 1.2 + R()] });
    blobs.push({ th: Math.atan2(33.6, -28), el: Math.atan2(3.2, 43.7), r: 1.1 * DEG, c: [1, 0.3, 0.62, 2.2] });
    const cellW = 18 * DEG, cells = Array.from({ length: 24 }, () => ({ k: 0.6 + 0.8 * R(), open: R() < 0.6, win: R() < 0.55, o0: 0.15 + 0.3 * R() }));
    const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const half = new Uint16Array(W * H * 4), toH = THREE.DataUtils.toHalfFloat;
    for (let y = 0; y < H; y++) {
      const el = ((y + 0.5) / H - 0.5) * Math.PI, ce = Math.cos(el), sy = Math.sin(el);
      for (let x = 0; x < W; x++) {
        const th = ((x + 0.5) / W - 0.5) * 2 * Math.PI, dz = Math.sin(th) * ce;
        let r, g, b;
        if (el >= 0) {
          const t = Math.pow(ss(-0.02, 0.6, sy), 0.7), gl = Math.exp(-sy * 7) * (0.55 + 0.45 * Math.max(-dz, 0));
          r = 0.021 + (0.011 - 0.021) * t + 0.024 * gl; g = 0.031 + (0.017 - 0.031) * t + 0.012 * gl; b = 0.055 + (0.034 - 0.055) * t + 0.0045 * gl;
        } else { r = 0.010; g = 0.010; b = 0.012; }
        // the shop row (toward −z): a wall band to 30°, with open shop fronts low and windows above
        const row = ss(0.05, 0.55, -dz) * ss(-3 * DEG, 0, el) * (1 - ss(26 * DEG, 32 * DEG, el));
        if (row > 0) {
          const cu = (th + Math.PI) / cellW, ci = Math.floor(cu), cf = cu - ci, cell = cells[((ci % 24) + 24) % 24];
          let k = (street ? 0.05 : 0.08) * cell.k;
          if (cell.open) k += 1.0 * cell.k * ss(cell.o0, cell.o0 + 0.04, cf) * (1 - ss(cell.o0 + 0.42, cell.o0 + 0.46, cf)) * (1 - ss(9 * DEG, 11 * DEG, el));
          if (cell.win) k += 0.5 * ss(0.55, 0.58, cf) * (1 - ss(0.8, 0.83, cf)) * ss(15 * DEG, 16 * DEG, el) * (1 - ss(23 * DEG, 24 * DEG, el));
          if (street && cell.open) k += 1.1 * cell.k * ss(cell.o0 + 0.06, cell.o0 + 0.14, cf) * (1 - ss(cell.o0 + 0.28, cell.o0 + 0.36, cf)) * Math.exp(-Math.max(0, el - 8 * DEG) / (16 * DEG));
          r += row * k * 1.0; g += row * k * 0.64; b += row * k * 0.34;
        }
        // the far bank (toward +z): a low dim band
        const far = ss(0.1, 0.6, dz) * ss(-1 * DEG, 0, el) * (1 - ss(3 * DEG, 5 * DEG, el));
        r += far * 0.035; g += far * 0.024; b += far * 0.02;
        for (const bl of blobs) {
          let d = th - bl.th; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
          const de = el - bl.el, q2 = ((d * ce) ** 2 + (street ? (de > 0 ? de / 5 : de / 2.5) : de) ** 2) / (bl.r * bl.r);
          if (q2 < 9) { const e = Math.exp(-2 * q2) * bl.c[3]; r += e * bl.c[0]; g += e * bl.c[1]; b += e * bl.c[2]; }
        }
        const i = (y * W + x) * 4;
        half[i] = toH(r); half[i + 1] = toH(g); half[i + 2] = toH(b); half[i + 3] = toH(1);
      }
    }
    const t = new THREE.DataTexture(half, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
    t.mapping = THREE.EquirectangularReflectionMapping;
    t.colorSpace = THREE.LinearSRGBColorSpace;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    allTextures.add(t);
    // source + PMREM cube-UV target (half float, about 3 × the source area)
    envBytes += W * H * 8 + (W * H * 3) * 8;
    if (street) envStreet = t; else envTex = t;
    return t;
  }
  function useEnv(m, name, k = 1, street = false) { m.envMap = nightEnv(street); m.envMapIntensity = k; envUsers.add(name); return m; }

  // ---------- Patching ----------
  { const t0 = performance.now(); shared.uTbLattice.value = noiseLattice(); stats.mainSliceMaxMs = Math.max(stats.mainSliceMaxMs, performance.now() - t0); }
  function rep(src, find, repl, key) {
    if (!src.includes(find)) { const msg = `${key}: chunk "${find}" not found`; if (!patchErrors.includes(msg)) { patchErrors.push(msg); console.warn('materials: ' + msg); } return src; }
    return src.replace(find, repl);
  }
  function patch(mat, key, { uniforms = {}, head = '', body = '', basic = false, at = '#include <normal_fragment_maps>', vhead = '', vbody = '' } = {}) {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms, { uWet: shared.uWet, uTbLattice: shared.uTbLattice });
      let v = sh.vertexShader, f = sh.fragmentShader;
      v = rep(v, '#include <common>', '#include <common>\n' + VERT_HEAD + vhead, key);
      v = rep(v, '#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + (basic ? VERT_BODY : VERT_BODY_N) + vbody, key);
      f = rep(f, '#include <common>', '#include <common>\n' + FRAG_HEAD + vhead + head, key);
      f = rep(f, at, (basic ? '' : at + '\n') + body + (basic ? '\n' + at : ''), key);
      if (!basic) f = rep(f, '#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#ifdef USE_ENVMAP\n  radiance *= tbEnvK;\n  iblIrradiance *= tbEnvIrr;\n#endif', key);
      sh.vertexShader = v; sh.fragmentShader = f;
    };
    mat.customProgramCacheKey = () => 'tb11:' + key;
  }
  // object-space position and per-instance origin for lathe-built lanterns (ribs by angle, per-lantern variation)
  const LANTERN_V = {
    vhead: 'varying vec3 vTbObj;\nvarying vec3 vTbInst;\n',
    vbody: '{\n  vTbObj = transformed;\n  #ifdef USE_INSTANCING\n    vTbInst = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;\n  #else\n    vTbInst = modelMatrix[3].xyz;\n  #endif\n}\n',
  };
  // Round 7: moss cushion height (0..1, pads + tufts faded by footprint) and a derivative bump of the shading normal by a
  // height in metres (three.js perturbNormalArb form); shared by bark, tiles and quay stone.
  const MOSS_GLSL = /* glsl */`
float mossHeight(vec3 p) {
  float fw = length(fwidth(p));
  float pad = tbFbm(p * 9.0), tuft = tbFbm(p * 38.0 + 7.0);
  return 0.62 * pad + 0.38 * mix(0.5, tuft, 1.0 - smoothstep(0.004, 0.014, fw));
}
vec3 mossBump(vec3 n, float h) {
  vec3 q = -vViewPosition, sx = dFdx(q), sy = dFdy(q);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g);
}
`;
  const std = (p) => new THREE.MeshStandardMaterial(p);
  const phys = (p) => new THREE.MeshPhysicalMaterial(p);
  const v3 = (c) => new THREE.Vector3(c.r, c.g, c.b);

  // ---------- Material builders ----------
  // Lime-washed walls (turmeric, cream plaster, grey ridge mortar): flaked wash, rising damp with a tide line,
  // eave staining with streaks, splash wetness at the foot. opts.age 0..1, opts.eaveY: number or [a, b] (metres, world y).
  function wallMat(name, o, hex, defAge, foot = true) {
    const color = lin(o.color ?? hex);
    const age = THREE.MathUtils.clamp(o.age ?? defAge, 0, 1);
    const eave = Array.isArray(o.eaveY) ? o.eaveY : o.eaveY != null ? [o.eaveY, 0] : (name === 'wallTurmeric' ? [3.2, 6.2] : [0, 0]);
    const m = std({ color, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(0.8, 0.8) });
    checkPBR(name, color, 0, 0.9);
    useSet(m, 'wall', o.scale ?? 1);
    const U = { uAge: { value: age }, uEave: { value: new THREE.Vector2(eave[0] || 0, eave[1] || 0) }, uBare: { value: v3(lin('#a9a397')) }, uMould: { value: v3(lin('#2a2c22')) } };
    patch(m, name + (foot ? '' : '-nofoot'), {
      uniforms: U,
      head: 'uniform float uAge; uniform vec2 uEave; uniform vec3 uBare; uniform vec3 uMould;\n' + /* glsl */`
float tbEave(float e, float y, float nB) {
  if (e <= 0.0) return 0.0;
  float sx = tbFbm(vec3((vWPos.x + vWPos.z) * 2.2, 0.0, e));
  float len = (0.25 + 1.6 * sx * sx) * (0.4 + uAge);
  float below = e - y;
  return (1.0 - smoothstep(0.0, len, below)) * step(-0.05, below) * (0.6 + 0.4 * nB);
}`,
      body: BODY_START + /* glsl */`
diffuseColor.rgb = mix(diffuseColor.rgb, uBare * tbTex, tbMask);
float y = vWPos.y;
float nA = tbFbm(vWPos * vec3(1.3, 0.5, 1.3));
float nB = tbFbm(vWPos * vec3(6.0, 1.5, 6.0));
float ageK = 0.3 + 0.7 * uAge;
float footS = 0.0;
${foot ? `
float footH = (0.35 + 0.9 * nA) * (0.5 + 0.8 * uAge);
float footM = 1.0 - smoothstep(footH - 0.35, footH + 0.03 * nB, y);
float tide = smoothstep(footH - 0.18, footH - 0.04, y) * (1.0 - smoothstep(footH - 0.04, footH + 0.03, y));
footS = clamp(footM * (0.55 + 0.45 * nB) + tide * 0.35, 0.0, 1.0) * ageK;
float splash = uWet * (1.0 - smoothstep(0.15, 0.55 + 0.3 * nB, y));
` : 'float splash = 0.0;'}
// eave staining kept lighter than the damp foot: the lanterns hang under the eaves and the upper wall is where their
// light lands, so a dark band there kills the turmeric at night
float eaveS = clamp(0.7 * max(tbEave(uEave.x, y, nB), tbEave(uEave.y, y, nB)), 0.0, 1.0) * ageK;
vec3 mould = mix(uMould, diffuseColor.rgb * 0.35, 0.5);
diffuseColor.rgb = mix(diffuseColor.rgb, mould, footS * 0.85);
diffuseColor.rgb = mix(diffuseColor.rgb, mix(uMould, diffuseColor.rgb * 0.55, 0.65), eaveS * 0.5);
float stain = max(footS, eaveS);
roughnessFactor = mix(roughnessFactor, 0.97, stain * 0.3);
diffuseColor.rgb *= 1.0 - 0.3 * splash;
roughnessFactor = mix(roughnessFactor, 0.4, splash);
` + wetGLSL({ porous: 0.8, side: 0.15, rough: 0.5 }),
    });
    return m;
  }
  // Roof tiles (yin-yang): old (brown-grey, black moss), new (terracotta), glazed green (gate). opts.ribs=false for
  // a flat course-only texture when the geometry already models the ribs; opts.age overrides the moss amount.
  function tileMat(name, o, def) {
    const color = lin(o.color ?? def.hex);
    const ribs = o.ribs !== false;
    const m = std({ color, roughness: def.rough, metalness: 0, normalScale: new THREE.Vector2(1, 1) });
    checkPBR(name, color, 0, def.rough * 0.8);
    useSet(m, ribs ? 'tile' : 'tileFlat', o.scale ?? 1);
    if (def.glazed) useEnv(m, name, o.env ?? 1.8);
    // ribs modelled in the geometry (ribs: false): town's vertex colour is 1 on the cover-tile crowns and 0.8 in the
    // channels, so it doubles as the rib mask. Cover crowns are lighter fired clay, channels darker and mossy: the rows
    // need that value step to read at 10-15 m at night, where the normal map alone is lost.
    if (!ribs) m.vertexColors = true;
    m.defines = { ...(m.defines || {}), USE_UV: '' };
    const U = { uAge: { value: THREE.MathUtils.clamp(o.age ?? def.age, 0, 1) }, uMoss: { value: v3(lin(def.moss)) } };
    patch(m, name + (ribs ? '' : '-flat'), {
      uniforms: U,
      head: 'uniform float uAge; uniform vec3 uMoss;\n' + MOSS_GLSL,
      body: BODY_START + /* glsl */`
float capM = 0.5;
#ifdef USE_COLOR
  capM = smoothstep(0.84, 0.96, vColor.r);
  diffuseColor.rgb *= mix(vec3(0.6, 0.58, 0.57), vec3(1.72, 1.56, 1.38), capM);
#endif
// fired tiles vary row to row (kiln batches, replacements): tone noise in metres along u (across the rows), slower
// down-slope, with a slight warm/cool shift; breaks the even grid the rows make at 10-15 m
{
  float rowN = tbNoise(vec3(vUv.x * 2.6, vUv.y * 0.35, 17.0 + vWPos.z * 0.05));
  float rowF = tbNoise(vec3(vUv.x * 7.5, vUv.y * 1.1, 23.0));
  float rowH = tbHash(vec3(floor(vUv.x / 0.28), 3.0, floor(vWPos.y * 0.2 + vWPos.z * 0.2)));
  float tv = mix(mix(rowN, rowF, 0.4), rowH, 0.45);
  diffuseColor.rgb *= (0.74 + 0.52 * tv) * mix(vec3(1.04, 0.98, 0.93), vec3(0.95, 0.99, 1.04), tbNoise(vec3(vUv.x * 1.3, vUv.y * 0.5, 31.0)));
}
float pn = tbFbm(vWPos * 0.9);
float raw = (tbMask + 0.45 * (1.0 - capM) - 0.2 * capM) * (0.55 + 0.9 * pn);
float lo = 0.78 - 0.55 * uAge;
float cover = smoothstep(lo, lo + 0.22, raw);
float band = smoothstep(lo - 0.12, lo, raw) * (1.0 - cover);
// round 7 (the user: moss hard to see): the moss in the channels is cushions, not a flat stain. Old black moss at the
// matted base, living green on the cushion tops (linear (0.12, 0.2, 0.035), albedo about 0.17) where they face the
// sky; the shading normal is bumped by up to 1.2 cm so the cushions catch the lantern light along each channel.
float mh = cover * mossHeight(vWPos) * ${def.glazed ? '0.0' : '1.0'};   // the gate's glazed roof (praised) keeps its look
vec3 mossC = uMoss * (0.6 + 0.8 * tbFbm(vWPos * 3.1 + 5.0));
mossC = mix(mossC, vec3(0.12, 0.2, 0.035), smoothstep(0.4, 0.75, mh) * (0.4 + 0.6 * max(tbWN.y, 0.0)) * (0.5 + 0.5 * uAge));
diffuseColor.rgb *= 1.0 - 0.3 * band;
diffuseColor.rgb = mix(diffuseColor.rgb, mossC, cover);
roughnessFactor = mix(roughnessFactor, ${def.glazed ? '0.92' : '0.88'}, cover);
normal = mossBump(normal, mh * 0.012);
` + (def.glazed ? /* glsl */`
// glaze: thin and light on the crowns, pooled thicker and darker in the channels (height from the rib bake), glossy
// everywhere except moss; the crowns' curved normals then catch the env as highlight lines along each row
diffuseColor.rgb *= mix(0.62, 1.3, smoothstep(0.3, 0.8, tbH));
roughnessFactor = mix(0.2 + 0.06 * tbFbm(vWPos * 2.3), roughnessFactor, cover);
` : '') + wetGLSL({ porous: def.porous, side: 0.3, rough: def.wetRough, dryEnv: def.glazed ? 1 : 0.3 }) + /* glsl */`
// rain runs off the convex crowns within seconds and sheets down the channels: crowns get back most of the wet
// darkening, channels go a little darker, so the rows keep their value step in rain
diffuseColor.rgb *= 1.0 + uWet * (0.2 * capM * (1.0 - cover) - 0.12 * (1.0 - capM));
// wet sheen on the cover crowns only (water sheets off the convex tops; channels and moss stay matt), so the rows
// catch the lantern light as thin lines; kept at 0.45, rougher than the 0.25 that made a moon-glint dot grid
roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.4 + 0.08 * (tbFbm(vWPos * 1.7 + 3.0) - 0.5)), uWet * capM * (1.0 - cover) * step(0.2, def_glazed));
`.replace('def_glazed', def.rough > 0.5 ? '1.0' : '0.0'),
    });
    return m;
  }
  // Wood: plank grain; painted variants (shutters) chip at seams and edges; hull bands by height.
  function woodMat(name, o, { hex, rough = 1, paint = null, chip = 0.45, hull = null, scale = 1 }) {
    const color = lin(o.color ?? hex);
    const m = std({ color, roughness: rough, metalness: 0, normalScale: new THREE.Vector2(1, 1) });
    checkPBR(name, color, 0, 0.6 * rough);
    useSet(m, 'planks', scale);
    const U = { uPaint: { value: v3(lin(paint ?? '#000000')) }, uChip: { value: chip } };
    let body = BODY_START;
    if (hull) {
      m.defines = { ...(m.defines || {}), USE_UV: '' };
      // night readability: the strake is lifted to a full-chroma paint (max linear channel 0.5, sRGB ≈ 0.73, inside the
      // painted-wood range; 0.62 since round 4), a cream pinstripe under it, and the body is a mid oxide red rather than near-black
      const sc = lin(hull.stripe), smax = Math.max(sc.r, sc.g, sc.b, 1e-4); sc.multiplyScalar(Math.max(1, 0.62 / smax));
      Object.assign(U, { uStripe: { value: v3(sc) }, uBody: { value: v3(lin(hull.body)) }, uBottom: { value: v3(lin('#1c2a22')) }, uHullH: { value: hull.height }, uPin: { value: v3(lin('#d8cfb4')) } });
      body += /* glsl */`
float hv = vUv.y;
vec3 paint = uBody;
float bandS = smoothstep(uHullH - 0.25, uHullH - 0.24, hv) * (1.0 - smoothstep(uHullH - 0.065, uHullH - 0.055, hv));
paint = mix(paint, uStripe, bandS);
float pin = smoothstep(uHullH - 0.285, uHullH - 0.278, hv) * (1.0 - smoothstep(uHullH - 0.262, uHullH - 0.255, hv));
paint = mix(paint, uPin, pin);
float bottom = 1.0 - smoothstep(0.15, 0.17 + 0.03 * tbFbm(vWPos * 4.0), hv);
paint = mix(paint, uBottom, bottom);
float rail = smoothstep(uHullH - 0.05, uHullH - 0.04, hv);
float chipN = tbFbm(vWPos * 9.0) * 0.7 + tbFbm(vWPos * 31.0) * 0.3;
float chip = max(smoothstep(0.66, 0.7, chipN + 0.25 * tbMask), rail);
diffuseColor.rgb = mix(paint * (0.9 + 0.15 * tbTex.g), diffuseColor.rgb, chip);
roughnessFactor = mix(0.45, roughnessFactor, chip);
normal = normalize(mix(normal, tbGN, (1.0 - chip) * 0.4));
`;
    } else if (paint) {
      body += /* glsl */`
float chipN = tbFbm(vWPos * 9.0) * 0.7 + tbFbm(vWPos * 31.0) * 0.3;
float zone = smoothstep(0.5, 0.75, tbFbm(vWPos * 1.1 + 4.0) + 0.3 * (uChip - 0.5));
float chip = smoothstep(0.66, 0.7, chipN + 0.35 * tbMask) * zone;
vec3 pc = uPaint * (0.82 + 0.22 * tbTex.g) * (0.9 + 0.2 * tbFbm(vWPos * 1.3));
diffuseColor.rgb = mix(pc, diffuseColor.rgb * 0.8, chip);
roughnessFactor = mix(0.5, roughnessFactor, chip);
normal = normalize(mix(normal, tbGN, (1.0 - chip) * 0.45));
`;
    }
    m.userData.tbUniforms = U;
    // painted hulls and bare deck planks out in the rain reflect the lit row when wet (otherwise they only go darker)
    if (hull || name === 'plankWood') useEnv(m, name, hull ? 1.6 : 0.9);
    patch(m, name, { uniforms: U, head: 'uniform vec3 uPaint; uniform float uChip;\n' + (hull ? 'uniform vec3 uStripe; uniform vec3 uBody; uniform vec3 uBottom; uniform float uHullH; uniform vec3 uPin;\n' : ''), body: body + wetGLSL({ porous: paint || hull ? 0.25 : 0.6, side: 0.2, rough: 0.2 }) });
    return m;
  }
  function stoneMat(name, o, { hex, scale, puddle, algaeTop = null, wetRough = 0.25 }) {
    const color = lin(o.color ?? hex);
    const m = std({ color, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(1, 1) });
    checkPBR(name, color, 0, 0.8);
    useSet(m, 'stone', o.scale ?? scale);
    useEnv(m, name, o.env ?? 1.6, true);
    const U = { uAlgae: { value: algaeTop ?? -99 }, uMossJ: { value: v3(lin('#2c3a1e')) } };
    patch(m, name, {
      uniforms: U,
      head: 'uniform float uAlgae; uniform vec3 uMossJ;\n',
      body: BODY_START + /* glsl */`
float jz = smoothstep(0.55, 0.75, tbFbm(vWPos * 0.7 + 2.0));
diffuseColor.rgb *= 1.0 - 0.3 * tbMask;
diffuseColor.rgb = mix(diffuseColor.rgb, uMossJ * (0.6 + 0.6 * tbFbm(vWPos * 7.0)), tbMask * jz * 0.8);
float al = 1.0 - smoothstep(uAlgae - 0.3, uAlgae + 0.15 * (tbFbm(vWPos * vec3(3.0, 0.5, 3.0)) - 0.5), vWPos.y);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.028, 0.04, 0.02) * (0.8 + 0.5 * tbFbm(vWPos * 5.0)), al * 0.85);
roughnessFactor = mix(roughnessFactor, 0.3, al);
` + wetGLSL({ porous: 0.85, side: algaeTop != null ? 0.45 : 0.25, rough: wetRough, puddle, dryEnv: 0.3, puddleRough: 0.14 }),
    });
    return m;
  }

  const B = {
    // yellow lime wash (no measured entry; estimate from ochre pigment in lime): linear albedo ≈ (0.69, 0.42, 0.07),
    // luminance ≈ 0.45 before the wash texture (mean 0.9), so the lit wall lands near the brief's #d8aa3c
    wallTurmeric: (o) => wallMat('wallTurmeric', o, '#d9ab47', 0.6, true),
    plaster: (o) => wallMat('plaster', o, '#d8cfba', 0.45, true),
    ridgeMortar: (o) => wallMat('ridgeMortar', o, '#b4b0a6', 0.75, false),
    tileOld: (o) => tileMat('tileOld', o, { hex: '#6e5646', age: 0.85, rough: 1, moss: '#1c1f14', porous: 0.7, wetRough: 0.58 }),
    tileNew: (o) => tileMat('tileNew', o, { hex: '#a85a3a', age: 0.25, rough: 1, moss: '#23281a', porous: 0.6, wetRough: 0.58 }),
    tileGlazedGreen: (o) => tileMat('tileGlazedGreen', o, { hex: '#4f9446', age: 0.12, glazed: true, rough: 0.27, moss: '#1e2618', porous: 0.1, wetRough: 0.24 }),
    timberDark: (o) => woodMat('timberDark', o, { hex: '#4f3320', rough: 0.9 }),
    plankWood: (o) => {
      let hex = '#8a6a48';
      if (typeof o.tone === 'number' && o.tone > 1) hex = o.tone;
      else if (typeof o.tone === 'string') hex = o.tone;
      else if (typeof o.tone === 'number') hex = '#' + new THREE.Color('#b4926a').lerp(new THREE.Color('#3e2a1a'), THREE.MathUtils.clamp(o.tone, 0, 1)).getHexString();
      return woodMat('plankWood', { ...o, color: o.color ?? hex }, { hex, rough: 1 });
    },
    shutterTeal: (o) => woodMat('shutterTeal', o, { hex: '#4a3424', paint: o.paint ?? '#3a8a86', chip: o.age ?? 0.5 }),
    shutterGreen: (o) => woodMat('shutterGreen', o, { hex: '#4a3424', paint: o.paint ?? '#3f6b45', chip: o.age ?? 0.5 }),
    // warm grey granite / sandstone flags (linear lum ≈ 0.17-0.2): a blue-grey base turns violet under the cool hemi
    stonePaving: (o) => stoneMat('stonePaving', o, { hex: '#776f64', scale: 1, puddle: 1 }),
    quayStone: (o) => stoneMat('quayStone', o, { hex: '#746c61', scale: 1.5, puddle: 0.8, algaeTop: o.algaeTop ?? -0.45, wetRough: 0.28 }),
    brickGrey: (o) => {
      const color = lin(o.color ?? '#6b6f70');
      const m = std({ color, roughness: 1, metalness: 0 });
      checkPBR('brickGrey', color, 0, 0.85);
      useSet(m, 'brick', o.scale ?? 1);
      patch(m, 'brickGrey', { body: BODY_START + 'diffuseColor.rgb *= 1.0 + 0.25 * tbMask;\n' + wetGLSL({ porous: 0.8, side: 0.2, rough: 0.3 }) });
      return m;
    },
    fasciaRedGold: (o) => {
      const t = fasciaCanvases();
      const hgt = o.height ?? 0.4;
      const map = t.col.clone(), mm = t.msk.clone();
      for (const x of [map, mm]) { x.repeat.set(1 / 1.2, 1 / hgt); x.needsUpdate = true; allTextures.add(x); }
      // polished lacquer and burnished gilt: glossier, with a stronger env so the gold lines pick up the lit row
      const m = std({ map, metalnessMap: mm, metalness: 1, roughness: 0.28, color: 0xffffff });
      checkPBR('fasciaRedGold', lin('#ad2a1b'), 0, 0.28);
      checkPBR('fasciaRedGold-gilt', lin('#ebc56e'), 1, 0.28);
      useEnv(m, 'fasciaRedGold', o.env ?? 2.2);
      patch(m, 'fascia', { body: BODY_START.replace('tbH = tbMapS.a;', '') + wetGLSL({ porous: 0.1, side: 0.2, rough: 0.15, dryEnv: 1 }) });
      return m;
    },
    barkMoss: (o) => {
      const m = std({ color: 0xffffff, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(1.2, 1.2) });
      useSet(m, 'bark', o.scale ?? 1);
      const U = { uMoss: { value: new THREE.Vector3(0.091, 0.112, 0.024) }, uMossAmt: { value: (o.moss ?? 0.3) - 0.5 }, uDamp: { value: new THREE.Vector3(...(o.dampDir ?? [0.3, 0, 1])).normalize() } };
      patch(m, 'barkMoss', {
        uniforms: U,
        head: 'uniform vec3 uMoss; uniform float uMossAmt; uniform vec3 uDamp;\n' + MOSS_GLSL,
        body: BODY_START + /* glsl */`
{
  vec3 n = tbWN;
  float steep = 1.0 - smoothstep(0.25, 0.65, abs(n.y));
  float face = mix(n.y, 0.7 * dot(n, uDamp), steep);
  float rimN = tbFbm(vWPos * 22.0) - 0.5;
  float drip = max(tbFbm(vWPos * vec3(10.0, 1.2, 10.0)) - 0.45, 0.0) * steep;
  float bald = smoothstep(0.55, 0.72, tbFbm(vWPos * 1.7 + 4.0));
  float root = 1.0 - smoothstep(0.0, 0.9, vWPos.y);
  float raw = face + 0.22 * rimN + 0.5 * drip - 0.7 * bald + 0.25 * tbMask + 0.35 * root + uMossAmt;
  float cover = smoothstep(0.30, 0.42, raw);
  diffuseColor.rgb *= 1.0 - 0.3 * smoothstep(0.18, 0.30, raw) * (1.0 - cover);
  // round 7 (the user: moss hard to see at 3 m): cushions with volume. Height = 8-10 cm pads + 2-3 cm tufts (the tufts
  // fade with the pixel footprint), up to 1.6 cm proud; the shading normal is bumped by it, so the cushions shade and
  // catch the lantern light on their tops. Colour by height: dark matted base, uMoss body, young shoot tips a light
  // living yellow-green (linear (0.17, 0.27, 0.045), albedo about 0.22: inside measured moss, 0.1-0.25 in green), more
  // on the sky-facing side; brown dead patches stay.
  float mh = cover * mossHeight(vWPos);
  vec3 mc = mix(vec3(0.03, 0.042, 0.012), uMoss, smoothstep(0.12, 0.45, mh));
  mc = mix(mc, vec3(0.17, 0.27, 0.045), smoothstep(0.42, 0.78, mh) * (0.55 + 0.45 * max(tbWN.y, 0.0)));
  mc = mix(mc, vec3(0.11, 0.095, 0.05), smoothstep(0.7, 0.95, tbFbm(vWPos * 2.1 + 9.0)) * 0.45);
  diffuseColor.rgb = mix(diffuseColor.rgb, mc, cover);
  roughnessFactor = mix(roughnessFactor, 0.85, cover);
  normal = mossBump(normalize(mix(normal, tbGN, cover * 0.5)), mh * 0.016);
}
` + wetGLSL({ porous: 0.6, side: 0.35, rough: 0.3 }),
      });
      return m;
    },
    // Silk lantern (lit from inside). Silk is a diffuse transmitter, so its glow is nearly even across the face, not
    // the N·V falloff of a shaded ball (that read as "glossy CG ovals"): an even base, a warm bulb core seen through the
    // middle, panels slightly brighter between the ribs, dark rib lines (bamboo blocks the bulb), darker toward the
    // caps, no specular (roughness 1), a ±18 % gain and slight hue variation per lantern (bulbs and silk differ).
    // Ribs from the object-space lathe angle (opts.ribCount, 12 = town's lobes), filtered by footprint; the satin
    // weave shows only up close. The tassel (radius < 3.4 cm) is cord, not lit. opts.color, glow, intensity.
    silkLantern: (o) => {
      const silk = lin(o.color ?? '#c63a2e');
      const glow = lin(o.glow ?? '#ffb55a');
      const m = std({ color: silk.clone().multiplyScalar(0.35), roughness: 1, metalness: 0, emissive: 0x000000, side: THREE.DoubleSide });
      m.defines = { ...(m.defines || {}), USE_UV: '' };
      const U = { uSilk: { value: v3(silk) }, uGlow: { value: v3(glow) }, uGain: { value: o.intensity ?? 1.6 }, uRibN: { value: o.ribCount ?? 12 }, uThread: { value: o.thread ?? 0.0011 }, uSheen: { value: o.sheen ?? 1.0 } };
      m.userData.tbUniforms = U;
      patch(m, 'silkLantern', {
        uniforms: U, ...LANTERN_V,
        head: 'uniform vec3 uSilk; uniform vec3 uGlow; uniform float uGain; uniform float uRibN; uniform float uThread; uniform float uSheen;\n' + /* glsl */`
float tbSatin(vec2 uv) {
  const float N = 5.0, STEP = 2.0;
  vec2 c = floor(uv), f = fract(uv);
  float tie = mod(c.y - c.x * STEP, N);
  float across = sin(3.14159 * f.x);
  float toTie = min(tie + f.y, N - tie - f.y);
  float bulge = smoothstep(0.0, 1.2, toTie);
  return tie < 0.5 ? 0.55 * sin(3.14159 * f.y) : across * (0.6 + 0.4 * bulge);
}`,
        body: /* glsl */`
{
  vec3 tbGN = normalize(vNormal);
  vec3 V = normalize(vViewPosition);
  float ndv = clamp(abs(dot(tbGN, V)), 0.0, 1.0);
  float nY = abs(normalize(vWNrm).y);
  vec3 op = vTbObj;
  float rr = length(op.xz);
  float tassel = 1.0 - smoothstep(0.03, 0.036, rr);
  float t = atan(-op.z, op.x) * uRibN / 6.2831853;
  float fwT = length(fwidth(op.xz)) / max(rr, 0.01) * uRibN / 6.2831853;
  float dR = abs(fract(t + 0.5) - 0.5);
  float ribM = 1.0 - smoothstep(0.03, 0.03 + max(fwT, 0.01), dR);
  ribM = mix(ribM, 0.07, smoothstep(0.25, 0.7, fwT));
  float panel = mix(0.86 + 0.2 * sin(3.14159 * fract(t)), 0.98, smoothstep(0.2, 0.5, fwT));
  // round 7 (the user: the satin is not seeable at 1-3 m): threads in metres (1.1 mm, warp vertical along the meridians,
  // arc length around), not in UV (0.4 mm in UV was below a pixel everywhere)
  float ang = atan(-op.z, op.x);
  vec2 tu = vec2(ang * rr, op.y) / uThread;
  float tfw = max(fwidth(tu.x), fwidth(tu.y));
  float weave = mix(tbSatin(tu), 0.62, smoothstep(0.3, 1.0, tfw));
  float pole = 1.0 - 0.65 * smoothstep(0.45, 0.95, nY);
  float h1 = tbHash(floor(vTbInst * 13.0) + 0.5), h2 = tbHash(floor(vTbInst * 7.0) + 3.5);
  // slubs (hand-reeled silk): thicker threads in streaks about 1 cm wide and 10 cm long along the warp; they carry the
  // thread texture at 1-3 m where single threads are under a pixel
  float slub = smoothstep(0.38, 0.8, tbNoise(vec3(ang * rr * 90.0, op.y * 9.0, h1 * 50.0)));
  float lit = pole * panel * (1.0 - 0.8 * ribM) * (0.9 + 0.25 * (weave - 0.62)) * (0.93 + 0.14 * slub);
  // anisotropic sheen of the warp floats (Kajiya-Kay, fibre tangent T = the meridian, world up projected on the
  // surface). Transmitted: the bulb light leaves along the normal, a fibre scatters it into the plane normal to T, so a
  // bright band lies where V is perpendicular to T and slides along the lantern as the view moves. Reflected: the
  // sky and eave glow above (L = up), a narrower streak. Both only on the floats (the satin ties break them up close).
  vec3 upV = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
  vec3 T = upV - tbGN * dot(tbGN, upV);
  T = T / max(length(T), 1e-4);
  float tv = dot(V, T), th = dot(T, normalize(V + upV));
  float aniso = 0.6 * pow(max(1.0 - tv * tv, 0.0), 14.0) + 0.4 * pow(max(1.0 - th * th, 0.0), 40.0);
  float floatM = mix(smoothstep(0.3, 0.9, tbSatin(tu)), 0.72, smoothstep(0.3, 1.0, tfw));
  float sheen = uSheen * aniso * floatM * (0.7 + 0.6 * slub) * pole * (1.0 - ribM);
  vec3 em = uSilk * (0.62 + 0.38 * ndv) * lit;
  em += mix(uSilk, vec3(1.0, 0.86, 0.62), 0.45) * sheen * 0.7;
  em += uGlow * pow(ndv, 5.0) * (1.0 - 0.5 * nY) * 0.55 * lit;
  em += vec3(1.0, 0.9, 0.72) * pow(ndv, 22.0) * 0.6 * pole;
  em *= vec3(1.0, 0.92 + 0.16 * h2, 1.0) * (0.82 + 0.36 * h1) * (1.0 - 0.92 * tassel);
  totalEmissiveRadiance += em * uGain;
  diffuseColor.rgb *= (1.0 - 0.5 * ribM) * (1.0 - 0.4 * tassel);
}
`,
      });
      return m;
    },
    // Lantern caps and cord: gilt bands on the cap rims (metal, so the env map gives them their gold at night), black
    // lacquer on the cap discs and the cord.
    lanternFrame: (o) => {
      const gold = lin(o.gold ?? '#f0d28c'), black = lin(o.color ?? '#141010');
      checkPBR('lanternFrame-gold', gold, 1, 0.38);
      const m = std({ color: 0xffffff, roughness: 0.42, metalness: 0 });
      useEnv(m, 'lanternFrame', o.env ?? 1.2);
      const U = { uGold: { value: v3(gold) }, uBlack: { value: v3(black) } };
      patch(m, 'lanternFrame', {
        uniforms: U, ...LANTERN_V,
        head: 'uniform vec3 uGold; uniform vec3 uBlack;\n',
        body: /* glsl */`
{
  float rr = length(vTbObj.xz);
  float gold = (1.0 - smoothstep(0.55, 0.85, abs(normalize(vWNrm).y))) * smoothstep(0.012, 0.02, rr);
  diffuseColor.rgb = mix(uBlack, uGold, gold);
  metalnessFactor = gold;
  roughnessFactor = mix(0.42, 0.36, gold);
  totalEmissiveRadiance += uGold * gold * 0.04;
}
`,
      });
      return m;
    },
    // Cheap glass (glass-liquid.md §5): Fresnel opacity, warm rim from the lit interior (no env map), body tint;
    // keeps its value over a dark backdrop (dispersion-glass recipe pitfall: dark backdrop reads as a hole).
    glassJar: (o) => {
      const tint = lin(o.tint ?? '#dfe8d6');
      const m = phys({ color: tint.clone().multiplyScalar(0.3), roughness: 0.05, metalness: 0, ior: 1.5, transparent: true, depthWrite: false, specularIntensity: 1 });
      m.defines = { ...(m.defines || {}), USE_UV: '' };
      // small glints: the env map's lantern blobs and windows reflect in the glass (roughness 0.05)
      useEnv(m, 'glassJar', o.env ?? 2.2);
      const U = { uRim: { value: v3(lin(o.rim ?? '#ffcf96').multiplyScalar(0.5)) }, uBodyA: { value: o.opacity ?? 0.14 } };
      patch(m, 'glassJar', {
        uniforms: U,
        head: 'uniform vec3 uRim; uniform float uBodyA;\n',
        body: /* glsl */`
{
  // per-jar tint: old shop glass from different batches (amber, bottle green, pale blue, smoke, clear). Jars are merged,
  // so each jar's identity is rebuilt in the shader: the lathe UV v is the height above the jar's own base (so
  // vWPos.y - vUv.y is constant per jar), and the axis sits about one mean radius (6.5 cm) behind the surface along the
  // horizontal normal. A smooth noise of the axis position then varies between neighbours (>= 12.5 cm apart) but hardly
  // inside one jar, and drives a continuous palette loop (a discrete pick by world cell cut jars in two).
  float baseY = vWPos.y - vUv.y;
  vec2 nh = vWNrm.xz; float nl = length(nh);
  vec2 axisP = vWPos.xz - (nl > 0.2 ? 0.065 * nh / nl : vec2(0.0));
  float pick = fract(tbHash(vec3(floor(baseY * 50.0 + 0.5), 5.0, 1.0)) + 0.9 * tbNoiseHash(vec3(axisP.x * 6.0, baseY * 7.0, axisP.y * 6.0)));
  vec3 tA = vec3(1.4, 0.92, 0.45), tB = vec3(0.65, 1.25, 0.72), tC = vec3(0.72, 0.96, 1.35), tD = vec3(0.6, 0.57, 0.54), tE = vec3(1.12, 1.12, 1.08);
  float pk = pick * 5.0, fk = smoothstep(0.25, 0.75, fract(pk));
  int ik = int(floor(pk));
  vec3 c0 = ik == 0 ? tA : ik == 1 ? tB : ik == 2 ? tC : ik == 3 ? tD : tE;
  vec3 c1 = ik == 0 ? tB : ik == 1 ? tC : ik == 2 ? tD : ik == 3 ? tE : tA;
  vec3 tt = mix(c0, c1, fk);
  diffuseColor.rgb *= tt;
  vec3 V = normalize(vViewPosition);
  float ndv = clamp(abs(dot(normal, V)), 0.0, 1.0);
  float F = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
  diffuseColor.a = clamp(mix(uBodyA * (0.9 + 1.3 * tbNoise(vec3(axisP.x * 6.0 + 9.0, baseY * 7.0, axisP.y * 6.0))), 0.9, F), 0.0, 1.0);
  // rim glint: the lamp-lit edge of the glass plus a thin bright line where the silhouette turns
  float edge = smoothstep(0.35, 0.12, ndv);
  totalEmissiveRadiance += uRim * (1.3 * F + 0.04 + 0.6 * edge) * mix(vec3(1.0), tt, 0.5);
  // the lamp light scattered in the coloured glass body, so the tint reads against the warm wall behind
  totalEmissiveRadiance += 0.12 * tt * (1.0 - F);
}
`,
      });
      return m;
    },
    brass: (o) => {
      const color = lin('#f5e4ae');  // brass F0 (physical-values.md)
      const m = phys({ color, metalness: 1, roughness: 1, anisotropy: o.anisotropy ?? 0.6, anisotropyRotation: o.rotation ?? 0 });
      checkPBR('brass', color, 1, 0.3);
      useSet(m, 'brushed', o.scale ?? 1, ['normalMap']);
      useEnv(m, 'brass', o.env ?? 1);
      return m;
    },
    boatHull: (o) => woodMat('boatHull', o, { hex: '#5a4030', rough: 1, hull: { stripe: o.stripe ?? '#2b5fa8', body: o.body ?? '#9a5236', height: o.height ?? 0.55 } }),
    // Painted bow eye. Round 7 (the user): paint does not glow, so no emission at all; it darkens with the hull at night
    // and only catches nearby lantern light. Satin enamel (roughness 0.45) with the hull's env strength so the eye keeps
    // the hull's value relation instead of going matt black. opts.vertex: town's layered discs (colour per vertex).
    boatEye: (o) => {
      const off = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
      const m = o.vertex
        ? std({ vertexColors: true, roughness: 0.45, metalness: 0, side: THREE.DoubleSide, ...off })
        : std({ map: eyeCanvas(), transparent: true, alphaTest: 0.35, roughness: 0.45, metalness: 0, depthWrite: false, ...off });
      checkPBR('boatEye', lin('#f4f0e6'), 0, 0.45);
      return useEnv(m, 'boatEye', o.env ?? 1.6);
    },
    paper: (o) => {
      const t = paperCanvas(o.ruled !== false);
      const map = t.clone(); map.repeat.set(1 / 0.3, 1 / 0.3); map.needsUpdate = true; allTextures.add(map);
      const p = { map, roughness: 0.85, metalness: 0, side: THREE.DoubleSide, color: lin(o.color ?? '#ffffff') };
      if (o.glow != null) { p.emissive = lin(o.glow); p.emissiveMap = map; p.emissiveIntensity = o.intensity ?? 1.5; }
      checkPBR('paper', lin('#e6dcc2'), 0, 0.85);
      return std(p);
    },
    leafCutout: (o) => std({ map: leafCanvas(!!o.flowers), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6, metalness: 0, color: lin(o.color ?? '#ffffff') }),
    // Interior surfaces seen through the window: textured, with a warm lift so they read lamp-lit.
    darkInterior: (o) => {
      const kind = o.kind ?? 'wall';
      const color = lin(o.color ?? (kind === 'wood' ? '#5a3c26' : '#8a7050'));
      const m = std({ color, roughness: 1, metalness: 0 });
      checkPBR('darkInterior', color, 0, 0.8);
      useSet(m, kind === 'wood' ? 'planks' : 'wall', 1);
      const U = { uGlowC: { value: v3(lin(o.glowColor ?? (kind === 'wood' ? '#ffb070' : '#f2b98a'))) }, uGlowK: { value: o.glow ?? (kind === 'wood' ? 0.3 : 0.21) } };
      patch(m, 'darkInterior-' + kind, {
        uniforms: U,
        head: 'uniform vec3 uGlowC; uniform float uGlowK;\n',
        body: BODY_START + (kind === 'wood'
          // plank lines: seams and butt joints (bake mask) darkened, grain contrast raised so the counter reads as boards
          ? 'diffuseColor.rgb *= (1.0 - 0.6 * tbMask) * (1.0 + 1.4 * (tbTex.g - 0.75));\n'
          // lime plaster: soft patchy trowel tone in world metres; the bake's flake edges are only lightly raised (a 2.2×
          // gain turned a flake into a hard-edged light patch), and the patch tone is eased with smoothstep
          : 'diffuseColor.rgb *= (0.78 + 0.4 * smoothstep(0.15, 0.85, tbFbm(vWPos * 1.1 + 2.0))) * (0.94 + 0.12 * tbFbm(vWPos * 5.0)) * (1.0 + 0.7 * (tbTex.g - 0.88));\n')
          + 'totalEmissiveRadiance += diffuseColor.rgb * uGlowC * uGlowK * (0.7 + 0.3 * tbH);\n',
      });
      return m;
    },
    // Far bank (round 7): lit lime-wash, tile, timber and leaves in vertex colour (linear albedo, material white), shaded
    // by the scene's moon and sky like the near row, plus the bank's own lanterns and shop fronts as a small point-light
    // list evaluated only here (uFarL: xyz + intensity in cd, uFarC: colour; town fills it): E = I cos / (d^2 + 0.25),
    // added as direct diffuse x Lambert, the same form as three.js point lights. Not emissive: unlit walls stay dark.
    farFacade: (o) => {
      const m = std({ color: 0xffffff, vertexColors: true, roughness: 0.9, metalness: 0 });
      checkPBR('farFacade', lin('#d9ab47'), 0, 0.9);
      const N = 40;
      const U = { uFarL: { value: Array.from({ length: N }, () => new THREE.Vector4(0, -99, 0, 0)) }, uFarC: { value: Array.from({ length: N }, () => new THREE.Vector3()) } };
      m.userData.tbUniforms = U;
      patch(m, 'farFacade', {
        uniforms: U, at: '#include <lights_fragment_end>',
        head: `uniform vec4 uFarL[${N}]; uniform vec3 uFarC[${N}];\n`,
        body: /* glsl */`
{
  vec3 nW = normalize(vWNrm);
  vec3 irr = vec3(0.0);
  for (int i = 0; i < ${N}; i++) {
    vec3 d = uFarL[i].xyz - vWPos;
    float r2 = dot(d, d);
    irr += uFarC[i] * (uFarL[i].w * max(dot(nW, d * inversesqrt(max(r2, 1e-4))), 0.0) / (r2 + 0.25));
  }
  reflectedLight.directDiffuse += irr * BRDF_Lambert(material.diffuseColor);
}
`,
      });
      return m;
    },
    // Far bank silhouettes: unlit night blue (fog applies), optional lit windows box-filtered by footprint.
    farSilhouette: (o) => {
      const color = lin(o.color ?? '#13233d');
      const m = new THREE.MeshBasicMaterial({ color, fog: true });
      if (o.windows) {
        m.defines = { ...(m.defines || {}), USE_UV: '' };
        const U = { uWinK: { value: o.intensity ?? 1.1 }, uCell: { value: new THREE.Vector2(o.cellW ?? 2.4, o.cellH ?? 2.6) }, uFloors: { value: o.floors ?? 2 }, uLitFrac: { value: o.lit ?? 0.55 } };
        patch(m, 'farSilhouette-win', {
          basic: true, at: '#include <opaque_fragment>',
          uniforms: U,
          head: 'uniform float uWinK; uniform vec2 uCell; uniform float uFloors; uniform float uLitFrac;\n',
          body: /* glsl */`
{
  vec2 p = vUv / uCell;
  vec2 id = floor(p);
  vec2 fw = fwidth(p);
  float cov = tbPulse(p.x, 0.3, 0.68, fw.x) * tbPulse(p.y, 0.35, 0.75, fw.y);
  float lit = step(1.0 - uLitFrac, tbHash(vec3(id, 7.0))) * step(0.0, id.y) * step(id.y, uFloors - 1.0);
  vec3 wc = mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.66, 0.32), tbHash(vec3(id, 3.0)));
  outgoingLight += wc * cov * lit * uWinK;
}
`,
        });
      }
      return m;
    },
  };

  // ---------- API ----------
  const stable = (o) => JSON.stringify(Object.keys(o).sort().reduce((a, k) => { a[k] = o[k]; return a; }, {}));
  const warned = new Set();
  function get(name, opts = {}) {
    if (disposed) return null;
    const key = name + '|' + stable(opts || {});
    let m = cache.get(key);
    if (m) return m;
    const build = B[name];
    if (!build) {
      if (!warned.has(name)) { warned.add(name); console.warn(`materials: unknown name "${name}", grey fallback`); }
      m = std({ color: 0x808080, roughness: 0.8 });
    } else {
      m = build(opts || {});
    }
    m.name = name;
    cache.set(key, m);
    return m;
  }
  function setWetness(w, { instant = false } = {}) {
    wetTarget = THREE.MathUtils.clamp(+w || 0, 0, 1);
    if (instant || typeof requestAnimationFrame !== 'function') { shared.uWet.value = wetTarget; return; }
    if (wetRaf) return;
    wetLast = performance.now();
    const step = () => {
      wetRaf = 0;
      if (disposed) return;
      const now = performance.now(), dt = Math.min(0.1, (now - wetLast) / 1000); wetLast = now;
      // wetting is quick (≈ 2 s), drying slow (≈ 8 s)
      const tau = wetTarget > shared.uWet.value ? 2 : 8;
      shared.uWet.value += (wetTarget - shared.uWet.value) * (1 - Math.exp(-dt / tau));
      if (Math.abs(wetTarget - shared.uWet.value) < 0.002) shared.uWet.value = wetTarget;
      else wetRaf = requestAnimationFrame(step);
    };
    wetRaf = requestAnimationFrame(step);
  }
  const onToggle = (d) => { if (d && d.key === 'rain') setWetness(d.value ? 1 : 0); };
  ctx.events?.on?.('toggle', onToggle);

  function textureMB() {
    let b = 0;
    for (const s of sets.values()) b += s.bytes;
    for (const c of canvasTex) b += c.bytes;
    return (b + envBytes + noiseBytes) / (1024 * 1024);
  }
  function check() {
    const st = {};
    for (const [k, s] of sets) st[k] = `${s.state}@${s.size}`;
    return {
      q, materials: cache.size, textureMB: +textureMB().toFixed(1), sets: st,
      bakes: stats.bakes, bakeMsMax: Math.round(stats.bakeMsMax), bakeMsTotal: Math.round(stats.bakeMsTotal),
      mainSliceMaxMs: +stats.mainSliceMaxMs.toFixed(1), worker: !!worker, wetness: +shared.uWet.value.toFixed(3),
      // wet-look proxy (the measured wetGroundDelta needs two renders): roughness the ground uses at this wetness and
      // whether it has an env map to reflect
      wet: { uWet: +shared.uWet.value.toFixed(3), groundRough: +(0.9 + (0.25 - 0.9) * shared.uWet.value).toFixed(3), puddleRough: 0.14,
        envK: +(0.3 + 0.7 * shared.uWet.value).toFixed(3), env: envTex ? `${envTex.image.width}x${envTex.image.height} half` : null, envStreet: !!envStreet, envUsers: [...envUsers] },
      envMB: +(envBytes / (1024 * 1024)).toFixed(2),
      patchErrors: patchErrors.slice(), pbrWarnings: pbrWarnings.slice(), errors: stats.errors.slice(),
    };
  }
  function dispose() {
    disposed = true;
    if (wetRaf) cancelAnimationFrame(wetRaf);
    ctx.events?.off?.('toggle', onToggle);
    worker?.terminate(); worker = null;
    for (const m of cache.values()) m.dispose();
    for (const t of allTextures) t.dispose();
    cache.clear(); sets.clear(); allTextures.clear(); canvasTex.length = 0;
  }
  function onContextRestored() {
    // DataTextures and CanvasTextures keep their pixels on the CPU side: mark them for re-upload.
    for (const t of allTextures) t.needsUpdate = true;
  }

  // Bake every set the scene uses up front (preview first); canvases drawn when first asked for.
  started = true;
  for (const name of ['wall', 'tile', 'planks', 'stone', 'brick', 'bark', 'brushed']) getSet(name);
  for (const name of sets.keys()) if (!previewDone.has(name)) queueBake(name);
  const ready = Promise.all(queue).then(() => check());
  // Wait for the 128² previews (short; in the worker) so the first frames already show texture, at most 3 s.
  await Promise.race([Promise.all([...previewDone.values()]), new Promise((r) => setTimeout(r, 3000))]);

  return { get, check, dispose, onContextRestored, setWetness, ready };
}
