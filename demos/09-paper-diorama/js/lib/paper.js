// Copied unchanged from plugin/scenewright/skills/scenewright-materials/templates/paper.js (scenewright v0.31.0) for demo 09; edit the template, not this copy.
// paper.js — code-only paper and cardstock surface for scenewright-materials. Runs in Node, Web Workers and browsers; no
// dependencies. Tested in tests/stylized-look.test.mjs.
//
// paperFibre(): one tileable height field = Worley "pebbles" (the embossed tooth of heavy paper) at two scales + value
// noise at two scales + short curved fibres, normalised to unit variance; a separate soft "cloud" (mottle); packed into
// RGBA8: RG = tangent normal xy, B = tooth (detail around 0.5), A = cloud. Replaces scanned paper albedo / normal /
// roughness images. sheetLines(): the stacked-sheet stripes seen on the side of a book block or a paper stack.
//
// Adapted from papertrails `src/render/materials.js` (addPebbles, addFibres, makeProceduralFibre, packToTexture),
// © 2026 Shikhar, MIT (https://github.com/xikhar/papertrails). Licence text: THIRD_PARTY_NOTICES.md.

/** Small seeded PRNG (mulberry32). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable value noise with `cells` cells per tile, added to `out` with amplitude `amp`. */
export function addValueNoise(out, N, cells, amp, rng) {
  const g = new Float32Array(cells * cells);
  for (let i = 0; i < g.length; i++) g[i] = rng() * 2 - 1;
  for (let y = 0; y < N; y++) {
    const fy = (y / N) * cells, y0 = Math.floor(fy), ty0 = fy - y0, ty = ty0 * ty0 * (3 - 2 * ty0);
    const r0 = (y0 % cells) * cells, r1 = ((y0 + 1) % cells) * cells;
    for (let x = 0; x < N; x++) {
      const fx = (x / N) * cells, x0 = Math.floor(fx), tx0 = fx - x0, tx = tx0 * tx0 * (3 - 2 * tx0);
      const c0 = x0 % cells, c1 = (x0 + 1) % cells;
      const a = g[r0 + c0] + (g[r0 + c1] - g[r0 + c0]) * tx;
      const b = g[r1 + c0] + (g[r1 + c1] - g[r1 + c0]) * tx;
      out[y * N + x] += amp * (a + (b - a) * ty);
    }
  }
}

/** Tileable Worley F1 bumps ("pebbles"), `cells` per tile. */
export function addPebbles(out, N, cells, amp, rng) {
  const px = new Float32Array(cells * cells), py = new Float32Array(cells * cells), ph = new Float32Array(cells * cells);
  for (let i = 0; i < px.length; i++) { px[i] = rng(); py[i] = rng(); ph[i] = 0.6 + rng() * 0.4; }
  for (let y = 0; y < N; y++) {
    const fy = (y / N) * cells, cy = Math.floor(fy);
    for (let x = 0; x < N; x++) {
      const fx = (x / N) * cells, cx = Math.floor(fx);
      let best = 9, bh = 1;
      for (let j = -1; j <= 1; j++) {
        const yy = (cy + j + cells) % cells;
        for (let i = -1; i <= 1; i++) {
          const xx = (cx + i + cells) % cells, k = yy * cells + xx;
          const dx = cx + i + px[k] - fx, dy = cy + j + py[k] - fy, d = dx * dx + dy * dy;
          if (d < best) { best = d; bh = ph[k]; }
        }
      }
      const d = Math.min(1, Math.sqrt(best) / 0.75);
      out[y * N + x] += amp * ((1 - d * d) * bh - 0.45);
    }
  }
}

/** Short curved fibres splatted bilinearly with wrap-around (so the tile stays seamless). Lengths in texels. */
export function addFibres(out, N, count, amp, rng, { minLen = 10, maxLen = 56 } = {}) {
  for (let f = 0; f < count; f++) {
    let x = rng() * N, y = rng() * N, a = rng() * Math.PI * 2;
    const len = minLen + rng() * (maxLen - minLen), curve = (rng() - 0.5) * 0.12;
    const s = (rng() < 0.72 ? 1 : -0.8) * amp * (0.5 + rng() * 0.7); // mostly raised, some pressed in
    for (let i = 0; i < len; i++) {
      const w = s * Math.sin((Math.PI * i) / len);
      const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
      const x0 = ((ix % N) + N) % N, y0 = ((iy % N) + N) % N, x1 = (x0 + 1) % N, y1 = (y0 + 1) % N;
      out[y0 * N + x0] += w * (1 - fx) * (1 - fy); out[y0 * N + x1] += w * fx * (1 - fy);
      out[y1 * N + x0] += w * (1 - fx) * fy; out[y1 * N + x1] += w * fx * fy;
      x += Math.cos(a); y += Math.sin(a); a += curve;
    }
  }
}

/** Zero mean, unit RMS, in place. */
export function normalise(a) {
  let m = 0;
  for (let i = 0; i < a.length; i++) m += a[i];
  m /= a.length;
  let v = 0;
  for (let i = 0; i < a.length; i++) { a[i] -= m; v += a[i] * a[i]; }
  const s = 1 / Math.sqrt(v / a.length + 1e-12);
  for (let i = 0; i < a.length; i++) a[i] *= s;
  return a;
}

/**
 * Build a tileable paper surface of N×N texels (power of two; 512 for the light profile, 1024 showcase).
 * Cell and fibre counts are given for N = 1024 and scaled with N, so features keep their size in texels.
 * Returns { N, height, cloud, rgba } — rgba: Uint8Array N*N*4 packed (RG normal, B tooth, A cloud), linear data
 * (NoColorSpace), RepeatWrapping, mipmaps on.
 * Shader use: albedo *= 2.0 * mix(0.5, tooth, toothAmt) * mix(1.0, cloud * 2.0, cloudAmt); sample twice at
 * scales 1 and 3.73 (+ offset) so the repeat never lines up.
 */
export function paperFibre(N = 512, { seed = 0x51f1b2e, normalStrength = 0.24, toothGain = 0.16, cloudGain = 0.16, fibres = 2600 } = {}) {
  const rng = mulberry32(seed), k = N / 1024;
  const h = new Float32Array(N * N);
  addPebbles(h, N, Math.max(8, Math.round(96 * k)), 0.8, rng);
  addPebbles(h, N, Math.max(12, Math.round(190 * k)), 0.5, rng);
  addValueNoise(h, N, Math.max(8, Math.round(170 * k)), 0.5, rng);
  addValueNoise(h, N, Math.max(8, Math.round(256 * k)), 0.4, rng);
  addFibres(h, N, Math.round(fibres * k * k), 0.7, rng, { minLen: 10 * k, maxLen: 56 * k });
  normalise(h);
  const cloud = new Float32Array(N * N);
  addValueNoise(cloud, N, 9, 1.0, rng); addValueNoise(cloud, N, 17, 0.7, rng); addValueNoise(cloud, N, 36, 0.35, rng);
  normalise(cloud);
  const rgba = new Uint8Array(N * N * 4), q = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < N; y++) {
    const yu = ((y + N - 1) % N) * N, yd = ((y + 1) % N) * N;
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const dx = (h[y * N + ((x + 1) % N)] - h[y * N + ((x + N - 1) % N)]) * normalStrength;
      const dy = (h[yd + x] - h[yu + x]) * normalStrength;
      const il = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      rgba[i * 4] = q(-dx * il * 0.5 + 0.5);
      rgba[i * 4 + 1] = q(-dy * il * 0.5 + 0.5);
      rgba[i * 4 + 2] = q(0.5 + h[i] * toothGain);
      rgba[i * 4 + 3] = q(0.5 + cloud[i] * cloudGain);
    }
  }
  return { N, height: h, cloud, rgba };
}

/**
 * Stacked-sheet stripes for the side of a paper stack or book block: W×H luminance (0–1), stripes run along x.
 * Bands 3–10 px tall with darker wobbly gaps; the side face multiplies its colour by this.
 */
export function sheetLines(W = 256, H = 64, { seed = 7, minBand = 3, maxBand = 10, gap = 0.55 } = {}) {
  const rng = mulberry32(seed), out = new Float32Array(W * H).fill(1);
  const wob = new Float32Array(W);
  addValueNoise(wob, W, 8, 1, rng); // reuse as a 1-row field (N = W, first row only is read)
  let y = 0;
  while (y < H) {
    const band = minBand + Math.floor(rng() * (maxBand - minBand + 1)), tone = 0.92 + rng() * 0.08;
    for (let yy = y; yy < Math.min(H, y + band); yy++) for (let x = 0; x < W; x++) out[yy * W + x] = tone;
    const gy = Math.min(H - 1, y + band), wobble = (rng() - 0.5) * 0.6;
    for (let x = 0; x < W; x++) {
      const yy = Math.max(0, Math.min(H - 1, Math.round(gy + wob[x] * wobble)));
      out[yy * W + x] = gap + rng() * 0.15;
    }
    y += band + 1;
  }
  return out;
}

/** Relative RMS of the tooth channel of a packed texture (≈ 2 × toothGain; the shader's toothAmt then brings the
 * on-screen fibre RMS to ~0.010–0.025 of luma, the band measured on shipped paper frames). */
export function toothRelRms(rgba) {
  let m = 0, v = 0; const n = rgba.length / 4;
  for (let i = 0; i < n; i++) m += rgba[i * 4 + 2];
  m /= n;
  for (let i = 0; i < n; i++) { const d = rgba[i * 4 + 2] - m; v += d * d; }
  return Math.sqrt(v / n) / m;
}
