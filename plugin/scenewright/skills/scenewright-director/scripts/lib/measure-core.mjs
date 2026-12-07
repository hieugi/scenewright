// Frame metrics with PASS/WARN gates for the scenewright test toolkit. Pure JS (no browser), deterministic.
// Metric definitions (lens from fine/coarse gradient ratio, shadow/highlight colour of the darkest/brightest 20 %,
// palette by seeded k-means in CIELAB with CIEDE2000) are adapted from papercraft's scripts/measure.py
// (https://github.com/xikhar/papercraft, MIT, (c) 2026 Shikhar); gates and profiles are the suite's own.
//
// An image is { width, height, data: Uint8Array RGB }. All numbers are measured at a working size whose SHORT side is
// `work` px (default 540, the toolkit's 960x540 shots), downscaled only, so blur in px means the same in every format.

import { resize } from './png.mjs';

// ---------- gates ----------------------------------------------------------------------------------------------------
// min/max: range (null = open). tol: max |value - target| when a target or baseline is given. low/high: fix hints.
const G = (min = null, max = null, tol = null, low = '', high = '') => ({ min, max, tol, low, high });

// "day": any lit scene, realistic or stylized. Only failures that are wrong in every style are gated; style-dependent
// numbers (shadow colour, blur, detail) are info until you calibrate ranges from approved frames (--calibrate).
const DAY = {
  lumaP5: G(0.01, 0.30, 0.06, 'blacks crushed: lift shadows (fill, bounce, a shadow tint), nothing pure black', 'no darks: the frame looks washed out; deepen contact shadows, add dark accents'),
  lumaP50: G(0.15, 0.78, 0.12, 'too dark overall: raise exposure or fill', 'too bright overall: lower exposure'),
  lumaP95: G(0.45, 0.96, 0.08, 'highlights dim and murky: brighten the key or the brightest surfaces (scenewright-lighting units-exposure.md)', 'highlights near clipping: lower exposure or bloom'),
  clipPct: G(null, 1.5, null, '', 'blown pixels: lower exposure or bloom; only small emissive areas may clip'),
  satMean: G(0.05, 0.80, 0.10, 'no colour at all (fine for fog or snow: judge by eye)', 'over-saturated, reads as toy plastic: lower the grade saturation'),
  chromaP95: G(12, 80, 12, 'no saturated accents anywhere', 'neon colours: cap the most saturated lights and albedos'),
  shadowWarmth: G(null, null, 0.12, 'shadows cooler than the target', 'shadows warmer than the target'),
  shadowChroma: G(null, null, 6, 'shadows greyer than the target: tint them with the world (scenewright-lighting shadows.md)', 'shadows more coloured than the target'),
  highlightWarmth: G(null, null, 0.10, 'highlights cooler than the target', 'highlights warmer than the target'),
  cornerCentre: G(0.40, 1.30, 0.15, 'corners near black: heavy vignette or dark surround', 'corners brighter than the centre: the subject sits in shadow (fine with a bright surround: judge by eye)'),
  focusHeight: G(null, null, 0.12, 'sharp band thinner than the target', 'sharp band wider than the target'),
  peakBlur: G(null, 1.6, null, '', 'even the sharpest band is soft: render scale, AA/TAA blur, focus distance'),
  dofSpread: G(null, null, 0.8, 'less depth of field than the target', 'more blur spread than the target'),
  grainRms: G(null, 0.035, 0.008, 'smoother than the target (plastic / vector fill?)', 'noisy flat areas: grain, compression or sparkle (scenewright-materials closeup.md)'),
  flatPct: G(null, null, 15, 'busier than the target', 'more bare flat colour than the target: detail inside surfaces, more pieces'),
  edgeDensity: G(null, null, 0.02, 'less detail than the target', 'busier than the target'),
  localContrast: G(null, null, 0.015, 'flatter than the target: a darker third value, deeper contact shadows', 'harsher than the target'),
  barePct: G(null, null, 12, '', 'emptier sharp band than the target: groups of different pieces (scenewright-procedural scene-assembly.md)'),
  paletteDE: G(null, 10, null, '', 'palette drifted from the target: re-tint the clusters with the largest dE'),
  paletteWorst: G(null, 18, null, '', 'a big colour area the target lacks, or a target colour you lack (see list)'),
};
const NIGHT = {
  ...DAY,
  lumaP5: G(null, 0.10, 0.05, '', 'night looks washed out: deepen the ambient'),
  lumaP50: G(0.04, 0.35, 0.08, 'too dark: things must stay readable in the ambient', 'too bright for night'),
  lumaP95: G(0.25, 0.92, 0.10, 'no bright practicals: light windows and lamps', 'too bright for night'),
  satMean: G(0.10, 0.80, 0.12, 'grey night: tinted ambient plus warm practicals, no neutral greys', 'over-saturated'),
  cornerCentre: G(0.05, 0.95, 0.15, 'corners crushed to black: lift the far background a little', 'corners as bright as the centre: let the night fall off'),
};
const FLAT = {
  ...DAY,
  lumaP5: G(0.0, 0.65, 0.08, '', 'no dark ink at all: text and outlines need contrast'),
  lumaP50: G(0.15, 0.95, 0.15, 'page too dark', 'page too bright'),
  lumaP95: G(0.45, 1.0, 0.08, 'page white dim', ''),
  cornerCentre: G(), peakBlur: G(), focusHeight: G(), dofSpread: G(),
};
export const PROFILES = { day: DAY, night: NIGHT, flat: FLAT };

export const ROWS = [
  ['lumaP5', 3], ['lumaP50', 3], ['lumaP95', 3], ['lumaMean', 3], ['clipPct', 2], ['satMean', 3], ['chromaMean', 1],
  ['chromaP95', 1], ['shadowHex', 's'], ['shadowWarmth', 3], ['shadowChroma', 1], ['highlightHex', 's'], ['highlightWarmth', 3],
  ['warmthLR', 3], ['cornerCentre', 2], ['focusCentre', 2], ['focusHeight', 2], ['tiltShift', 2], ['peakBlur', 2],
  ['dofSpread', 2], ['grainRms', 4], ['flatPct', 1], ['edgeDensity', 3], ['localContrast', 3], ['barePct', 1],
  ['paletteDE', 1], ['paletteWorst', 1],
];

// ---------- colour ---------------------------------------------------------------------------------------------------
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c) => { c = Math.min(1, Math.max(0, c)); return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055; };
const WHITE = [0.95047, 1, 1.08883];
export function rgb2lab(r, g, b) {
  const R = lin(r), Gc = lin(g), B = lin(b);
  const X = (0.4124564 * R + 0.3575761 * Gc + 0.1804375 * B) / WHITE[0], Y = 0.2126729 * R + 0.7151522 * Gc + 0.072175 * B,
    Z = (0.0193339 * R + 0.119192 * Gc + 0.9503041 * B) / WHITE[2], d = 6 / 29;
  const f = (t) => (t > d ** 3 ? Math.cbrt(t) : t / (3 * d * d) + 4 / 29);
  const fx = f(X), fy = f(Y), fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
export function lab2rgb([L, a, b]) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200, d = 6 / 29;
  const inv = (t) => (t > d ? t ** 3 : 3 * d * d * (t - 4 / 29));
  const X = inv(fx) * WHITE[0], Y = inv(fy), Z = inv(fz) * WHITE[2];
  return [gam(3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z), gam(-0.969266 * X + 1.8760108 * Y + 0.041556 * Z), gam(0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z)];
}
export const hexOf = (rgb) => '#' + rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
export function parseHex(h) {
  h = String(h).trim().replace(/^#/, ''); if (h.length === 3) h = [...h].map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error('not a hex colour: #' + h);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}
const warmth = ([r, g, b]) => (r - b) / (r + g + b + 1e-6);
const rad = Math.PI / 180;
export function de2000(l1, l2) {
  const [L1, a1, b1] = l1, [L2, a2, b2] = l2;
  const cb7 = ((Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2) ** 7, g = 0.5 * (1 - Math.sqrt(cb7 / (cb7 + 25 ** 7)));
  const a1p = (1 + g) * a1, a2p = (1 + g) * a2, c1 = Math.hypot(a1p, b1), c2 = Math.hypot(a2p, b2);
  const h1 = ((Math.atan2(b1, a1p) / rad) % 360 + 360) % 360, h2 = ((Math.atan2(b2, a2p) / rad) % 360 + 360) % 360, zero = c1 * c2 === 0;
  let dh = h2 - h1; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360; if (zero) dh = 0;
  const dL = L2 - L1, dC = c2 - c1, dH = 2 * Math.sqrt(c1 * c2) * Math.sin((dh / 2) * rad), Lb = (L1 + L2) / 2, Cb = (c1 + c2) / 2, hs = h1 + h2;
  const hb = zero ? hs : Math.abs(h1 - h2) <= 180 ? hs / 2 : hs < 360 ? (hs + 360) / 2 : (hs - 360) / 2;
  const t = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) + 0.32 * Math.cos((3 * hb + 6) * rad) - 0.2 * Math.cos((4 * hb - 63) * rad);
  const dth = 30 * Math.exp(-(((hb - 275) / 25) ** 2)), rc = 2 * Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7));
  const sl = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2), sc = 1 + 0.045 * Cb, sh = 1 + 0.015 * Cb * t, rt = -Math.sin(2 * dth * rad) * rc;
  return Math.sqrt((dL / sl) ** 2 + (dC / sc) ** 2 + (dH / sh) ** 2 + rt * (dC / sc) * (dH / sh));
}

// ---------- small numeric helpers -------------------------------------------------------------------------------------
function percentiles(arr, ps) { const s = Float32Array.from(arr).sort(); return ps.map((p) => s[Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))))]); }
const median = (a) => percentiles(a, [50])[0];
function conv1d(src, W, H, k, horizontal) {
  const r = k.length >> 1, out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) {
      let xx = horizontal ? x + i : x, yy = horizontal ? y : y + i;   // symmetric padding
      if (xx < 0) xx = -xx - 1; else if (xx >= W) xx = 2 * W - xx - 1;
      if (yy < 0) yy = -yy - 1; else if (yy >= H) yy = 2 * H - yy - 1;
      s += k[i + r] * src[yy * W + xx];
    }
    out[y * W + x] = s;
  }
  return out;
}
function gauss(src, W, H, sigma) {
  const r = Math.round(4 * sigma), k = []; let s = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-0.5 * (i / sigma) ** 2); k.push(v); s += v; }
  const kk = k.map((v) => v / s); return conv1d(conv1d(src, W, H, kk, true), W, H, kk, false);
}
function sobel(L, W, H) {
  const gx = new Float32Array(W * H), gy = new Float32Array(W * H);
  const at = (x, y) => L[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    gx[y * W + x] = (at(x + 1, y - 1) - at(x - 1, y - 1) + 2 * (at(x + 1, y) - at(x - 1, y)) + at(x + 1, y + 1) - at(x - 1, y + 1)) / 8;
    gy[y * W + x] = (at(x - 1, y + 1) - at(x - 1, y - 1) + 2 * (at(x, y + 1) - at(x, y - 1)) + at(x + 1, y + 1) - at(x + 1, y - 1)) / 8;
  }
  return [gx, gy];
}
function maxFilter(a, W, H, size) {
  const r = size >> 1; let cur = a;
  for (const horiz of [true, false]) {
    const out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let m = -Infinity;
      for (let i = -r; i <= r; i++) { const xx = horiz ? Math.min(W - 1, Math.max(0, x + i)) : x, yy = horiz ? y : Math.min(H - 1, Math.max(0, y + i)); m = Math.max(m, cur[yy * W + xx]); }
      out[y * W + x] = m;
    }
    cur = out;
  }
  return cur;
}
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------- palette ---------------------------------------------------------------------------------------------------
export function palette(img, k = 8, step = 4, seed = 1) {
  const pts = [];
  for (let y = 0; y < img.height; y += step) for (let x = 0; x < img.width; x += step) { const i = 3 * (y * img.width + x); pts.push(rgb2lab(img.data[i] / 255, img.data[i + 1] / 255, img.data[i + 2] / 255)); }
  const rnd = mulberry32(seed), d2 = (p, c) => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
  const C = [pts[Math.floor(rnd() * pts.length)]]; const dist = pts.map((p) => d2(p, C[0]));
  while (C.length < k) {   // k-means++ seeding
    const s = dist.reduce((a, b) => a + b, 0); if (s <= 0) break;
    let u = rnd() * s, j = 0; while (j < pts.length - 1 && (u -= dist[j]) > 0) j++;
    C.push(pts[j]); for (let i = 0; i < pts.length; i++) dist[i] = Math.min(dist[i], d2(pts[i], pts[j]));
  }
  const idx = new Int32Array(pts.length);
  for (let it = 0; it < 40; it++) {
    for (let i = 0; i < pts.length; i++) { let best = 0, bd = Infinity; for (let j = 0; j < C.length; j++) { const d = d2(pts[i], C[j]); if (d < bd) { bd = d; best = j; } } idx[i] = best; }
    const acc = C.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < pts.length; i++) { const a = acc[idx[i]]; a[0] += pts[i][0]; a[1] += pts[i][1]; a[2] += pts[i][2]; a[3]++; }
    let moved = 0;
    for (let j = 0; j < C.length; j++) if (acc[j][3]) { const n = [acc[j][0] / acc[j][3], acc[j][1] / acc[j][3], acc[j][2] / acc[j][3]]; moved = Math.max(moved, d2(n, C[j])); C[j] = n; }
    if (moved < 1e-6) break;
  }
  const count = new Array(C.length).fill(0); for (const j of idx) count[j]++;
  return C.map((c, j) => ({ hex: hexOf(lab2rgb(c)), share: +(count[j] / pts.length).toFixed(3), lab: c.map((v) => +v.toFixed(2)) }))
    .filter((c) => c.share > 0).sort((a, b) => b.share - a.share || (a.hex < b.hex ? -1 : 1));
}
/** Written palette: "#aabbcc,#ddeeff" or "#aabbcc:0.3 #ddeeff:0.7" → [{hex, share, lab}]. */
export function paletteFromHexes(spec) {
  const items = String(spec).replace(/,/g, ' ').split(/\s+/).filter(Boolean).map((it) => { const [h, s] = it.split(':'); const rgb = parseHex(h); return { hex: hexOf(rgb), share: s ? +s : null, lab: rgb2lab(...rgb) }; });
  const known = items.reduce((a, c) => a + (c.share || 0), 0), free = items.filter((c) => c.share == null);
  for (const c of free) c.share = known < 1 ? (1 - known) / free.length : 0;
  const tot = items.reduce((a, c) => a + c.share, 0) || 1; for (const c of items) c.share /= tot;
  return items;
}
/** Share-weighted nearest-colour distance. Image target: symmetric; written palette: frame→palette only. */
export function paletteDistance(pal, ref, written = false, big = 0.05) {
  const D = pal.map((a) => ref.map((b) => de2000(a.lab, b.lab)));
  const a2b = D.map((r) => Math.min(...r)), b2a = ref.map((_, j) => Math.min(...D.map((r) => r[j])));
  const sa = pal.reduce((s, c) => s + c.share, 0), sb = ref.reduce((s, c) => s + c.share, 0);
  const fwd = pal.reduce((s, c, i) => s + a2b[i] * c.share, 0) / sa, back = ref.reduce((s, c, j) => s + b2a[j] * c.share, 0) / sb;
  const worst = [...pal.filter((c) => c.share >= big).map((c) => a2b[pal.indexOf(c)]), ...(written ? [] : ref.filter((c) => c.share >= big).map((c) => b2a[ref.indexOf(c)]))];
  return {
    paletteDE: +(written ? fwd : (fwd + back) / 2).toFixed(2), paletteWorst: +Math.max(0, ...worst).toFixed(2),
    missing: ref.map((c, j) => ({ hex: c.hex, share: +c.share.toFixed(3), nearest: pal[D.map((r) => r[j]).indexOf(b2a[j])].hex, dE: +b2a[j].toFixed(1) })).filter((m) => m.dE > 10),
  };
}

// ---------- lens: defocus per band from the fine/coarse gradient ratio ------------------------------------------------
// For an edge blurred by sigma_b, |grad| after a Gaussian pre-blur s is ~ C / sqrt(sigma_b^2 + s^2), so the ratio
// R = g(s1) / g(s2) gives sigma_b = sqrt((s2^2 - R^2 s1^2) / (R^2 - 1)), independent of edge contrast.
function lens(L, W, H, bands = 10, grid = [8, 6], s1 = 1, s2 = 4) {
  const [ax, ay] = sobel(gauss(L, W, H, s1), W, H), [bx, by] = sobel(gauss(L, W, H, s2), W, H);
  const n = W * H, sig = new Float32Array(n), g2 = new Float32Array(n), pk = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const g1 = Math.hypot(ax[i], ay[i]); g2[i] = Math.hypot(bx[i], by[i]);
    const R = Math.min(s2 / s1 - 1e-3, Math.max(1.0005, g1 / Math.max(g2[i], 1e-9)));
    sig[i] = Math.sqrt(Math.max(0, (s2 * s2 - R * R * s1 * s1) / (R * R - 1)));
  }
  const B = 8;   // non-maximum suppression across the edge (4 direction bins), away from the border
  for (let y = B; y < H - B; y++) for (let x = B; x < W - B; x++) {
    const i = y * W + x, g = g2[i], ang = ((Math.atan2(by[i], bx[i]) / rad) + 180) % 180;
    const [dx, dy] = ang < 22.5 || ang >= 157.5 ? [1, 0] : ang < 67.5 ? [1, 1] : ang < 112.5 ? [0, 1] : [-1, 1];
    if (g >= g2[i - dy * W - dx] && g >= g2[i + dy * W + dx]) pk[i] = 1;
  }
  const blurOf = (x0, x1, y0, y1) => {
    const vals = []; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) vals.push(g2[y * W + x]);
    const thr = Math.max(0.004, percentiles(vals, [70])[0]), sel = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * W + x; if (pk[i] && g2[i] > thr) sel.push(sig[i]); }
    return sel.length >= 30 ? median(sel) : null;
  };
  const blur = Array.from({ length: bands }, (_, i) => blurOf(0, W, Math.floor((i * H) / bands), Math.floor(((i + 1) * H) / bands)));
  const tiles = []; for (let j = 0; j < grid[1]; j++) for (let i = 0; i < grid[0]; i++) tiles.push(blurOf(Math.floor((i * W) / grid[0]), Math.floor(((i + 1) * W) / grid[0]), Math.floor((j * H) / grid[1]), Math.floor(((j + 1) * H) / grid[1])));
  const out = { blurBands: blur.map((v) => (v == null ? null : +v.toFixed(2))) };
  const tv = tiles.filter((v) => v != null);
  if (tv.length >= 6) { const [p10, p90] = percentiles(tv, [10, 90]); out.dofSpread = +(Math.sqrt(p90 * p90 + 1) / Math.sqrt(p10 * p10 + 1)).toFixed(2); }
  const s = blur.map((v) => (v == null ? null : 1 / Math.sqrt(v * v + 1))), have = s.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
  if (have.length < 3) { out.focusRows = [0, 1]; return out; }
  const pkI = have.reduce((a, i) => (s[i] > s[a] ? i : a), have[0]), half = 0.5 * s[pkI];
  const cross = (i, j) => (s[j] == null ? j + 0.5 : i + 0.5 + (s[i] !== s[j] ? (s[i] - half) / (s[i] - s[j]) : 0.5) * (j - i));
  let lo = pkI; while (lo > 0 && s[lo - 1] != null && s[lo - 1] >= half) lo--;
  let hi = pkI; while (hi < bands - 1 && s[hi + 1] != null && s[hi + 1] >= half) hi++;
  const top = lo > 0 ? cross(lo, lo - 1) : 0, bot = hi < bands - 1 ? cross(hi, hi + 1) : bands;
  let ws = 0, wc = 0; for (let i = lo; i <= hi; i++) { ws += s[i]; wc += (i + 0.5) * s[i]; }
  const st = s[pkI] / s[have[0]], sb = s[pkI] / s[have.at(-1)], tall = H / Math.min(W, H);
  Object.assign(out, { focusCentre: +(wc / ws / bands).toFixed(3), focusHeight: +(((bot - top) / bands) * tall).toFixed(3), focusRows: [+(Math.max(top, 0) / bands).toFixed(3), +(Math.min(bot, bands) / bands).toFixed(3)], tiltShift: +Math.max(st, sb).toFixed(2), peakBlur: +blur[pkI].toFixed(2) });
  return out;
}

// ---------- metrics ---------------------------------------------------------------------------------------------------
/** Resize so the short side is `work` px (downscale only). */
export function toWorkSize(img, work = 540) {
  const k = work / Math.min(img.width, img.height);
  return k < 1 ? resize(img, Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k))) : img;
}

export function measure(img0, { work = 540, k = 8 } = {}) {
  const img = toWorkSize(img0, work), { width: W, height: H, data } = img, n = W * H;
  const L = new Float32Array(n), sat = new Float32Array(n);
  let lumSum = 0, clip = 0;
  for (let i = 0; i < n; i++) {
    const r = data[3 * i] / 255, g = data[3 * i + 1] / 255, b = data[3 * i + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    L[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b; lumSum += L[i]; sat[i] = mx > 0 ? (mx - mn) / mx : 0;
    if (mx >= 254 / 255) clip++;
  }
  const [p5, p20, p50, p80, p95] = percentiles(L, [5, 20, 50, 80, 95]);
  const m = { lumaP5: +p5.toFixed(3), lumaP50: +p50.toFixed(3), lumaP95: +p95.toFixed(3), lumaMean: +(lumSum / n).toFixed(3), clipPct: +((clip / n) * 100).toFixed(2) };
  let litN = 0, litS = 0, allS = 0; for (let i = 0; i < n; i++) { allS += sat[i]; if (L[i] > 0.06) { litN++; litS += sat[i]; } }
  m.satMean = +(litN / n > 0.2 ? litS / litN : allS / n).toFixed(3);   // near-black pixels have meaningless saturation
  const chroma = []; for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const i = 3 * (y * W + x), lab = rgb2lab(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255); chroma.push(Math.hypot(lab[1], lab[2])); }
  m.chromaMean = +(chroma.reduce((a, b) => a + b, 0) / chroma.length).toFixed(1); m.chromaP95 = +percentiles(chroma, [95])[0].toFixed(1);
  // colour of the darkest 20 % (shadows) and the brightest unsaturated 20 % (lit neutral surfaces)
  const mean3 = (pred) => { let r = 0, g = 0, b = 0, c = 0; for (let i = 0; i < n; i++) if (pred(i)) { r += data[3 * i]; g += data[3 * i + 1]; b += data[3 * i + 2]; c++; } return c ? [r / c / 255, g / c / 255, b / c / 255] : null; };
  const sh = mean3((i) => L[i] <= p20), neutral = mean3((i) => L[i] >= p80 && sat[i] < 0.35), hl = neutral || mean3((i) => L[i] >= p80), shl = rgb2lab(...sh);
  Object.assign(m, { shadowHex: hexOf(sh), shadowWarmth: +warmth(sh).toFixed(3), shadowChroma: +Math.hypot(shl[1], shl[2]).toFixed(1), highlightHex: hexOf(hl), highlightWarmth: +warmth(hl).toFixed(3) });
  const third = (x0, x1) => mean3((i) => { const x = i % W; return x >= x0 && x < x1; });
  m.warmthLR = +(warmth(third(0, Math.floor(W / 3))) - warmth(third(Math.floor((2 * W) / 3), W))).toFixed(3);
  const box = (x0, x1, y0, y1) => { let s = 0, c = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { s += L[y * W + x]; c++; } return s / c; };
  const bw = Math.floor(W * 0.15), bh = Math.floor(H * 0.15);
  const corners = (box(0, bw, 0, bh) + box(W - bw, W, 0, bh) + box(0, bw, H - bh, H) + box(W - bw, W, H - bh, H)) / 4;
  m.cornerCentre = +(corners / Math.max(1e-6, box(Math.floor(W * 0.3), Math.floor(W * 0.7), Math.floor(H * 0.3), Math.floor(H * 0.7)))).toFixed(3);
  const ln = lens(L, W, H);
  for (const key of ['focusCentre', 'focusHeight', 'tiltShift', 'peakBlur', 'dofSpread']) m[key] = ln[key] ?? null;
  // detail inside the sharp band: grain on flat areas, bare flat share, edge density, local contrast, empty blocks
  const y0 = Math.floor(ln.focusRows[0] * H), y1 = Math.min(H, Math.max(y0 + 16, Math.ceil(ln.focusRows[1] * H))), BH = y1 - y0;
  const band = L.subarray(y0 * W, y1 * W), [gx, gy] = sobel(band, W, BH), g = new Float32Array(W * BH);
  for (let i = 0; i < g.length; i++) g[i] = Math.hypot(gx[i], gy[i]);
  const bp1 = gauss(band, W, BH, 1), bp4 = gauss(band, W, BH, 4), mf = maxFilter(g, W, BH, 9);
  let flatN = 0, grainS = 0, grainN = 0, edgeN = 0;
  for (let y = 0; y < BH; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, flat = mf[i] < 0.06; if (flat) flatN++; if (g[i] > 0.1) edgeN++;
    if (flat && y >= 12 && y < BH - 12 && x >= 12 && x < W - 12) { const d = bp1[i] - bp4[i]; grainS += d * d; grainN++; }
  }
  m.grainRms = grainN >= 500 ? +Math.sqrt(grainS / grainN).toFixed(4) : null;
  m.flatPct = +((flatN / (W * BH)) * 100).toFixed(1); m.edgeDensity = +(edgeN / (W * BH)).toFixed(3);
  const blocks = (bs, fn) => { const out = []; for (let by = 0; by + bs <= BH; by += bs) for (let bx = 0; bx + bs <= W; bx += bs) out.push(fn(bx, by, bs)); return out; };
  const lc = blocks(16, (bx, by, bs) => { let s = 0, s2 = 0; for (let y = by; y < by + bs; y++) for (let x = bx; x < bx + bs; x++) { const v = band[y * W + x]; s += v; s2 += v * v; } const mu = s / bs / bs; return Math.sqrt(Math.max(0, s2 / bs / bs - mu * mu)); });
  m.localContrast = lc.length ? +(lc.reduce((a, b) => a + b, 0) / lc.length).toFixed(3) : null;
  const bare = blocks(32, (bx, by, bs) => { let e = 0; for (let y = by; y < by + bs; y++) for (let x = bx; x < bx + bs; x++) if (g[y * W + x] > 0.15) e++; return e / bs / bs < 0.01; });
  m.barePct = bare.length ? +((bare.filter(Boolean).length / bare.length) * 100).toFixed(1) : null;
  // neutrality at full size (not in ROWS, so never gated or calibrated): a strict-grey diagnostic frame must read 0
  const gs = grayStats(img0); m.nonGrayPx = gs.nonGrayPx; m.grayMax = gs.grayMax;
  return { metrics: m, extra: { workSize: [W, H], blurBands: ln.blurBands, focusRows: ln.focusRows, palette: palette(img, k) } };
}

// ---------- gates -----------------------------------------------------------------------------------------------------
/** Profile gates merged with a ranges object ({metric: {min,max,tol,low,high}} | [min,max] | null to drop). */
export function loadRanges(profile = 'day', user = null) {
  if (!PROFILES[profile]) throw new Error(`unknown profile "${profile}" (${Object.keys(PROFILES).join(', ')})`);
  const r = Object.fromEntries(Object.entries(PROFILES[profile]).map(([k, v]) => [k, { ...v }]));
  for (const [k, v] of Object.entries(user?.ranges ?? user ?? {})) {
    if (k.startsWith('_')) continue;
    if (v === null) delete r[k]; else if (Array.isArray(v)) r[k] = { ...(r[k] || G()), min: v[0], max: v[1] ?? null }; else r[k] = { ...(r[k] || G()), ...v };
  }
  return r;
}

/** PASS / WARN / info per row. `target`: metrics of a target or baseline frame (enables tol checks). */
export function check(metrics, ranges, target = null) {
  return ROWS.map(([name, fmt]) => {
    const v = metrics[name], r = ranges[name] || {}, tv = target ? target[name] : null, tol = r.tol ?? null;
    const gated = r.min != null || r.max != null || (tol != null && typeof tv === 'number');
    let status = 'info', note = '', side = null;
    if (v == null) status = gated && !name.startsWith('palette') ? 'n/a' : 'info';
    else if (gated && typeof v === 'number') {
      status = 'PASS';
      if (r.min != null && v < r.min) { status = 'WARN'; side = 'low'; note = `below ${r.min}`; }
      else if (r.max != null && v > r.max) { status = 'WARN'; side = 'high'; note = `above ${r.max}`; }
      else if (tol != null && typeof tv === 'number' && Math.abs(v - tv) > tol) { status = 'WARN'; side = v < tv ? 'low' : 'high'; note = `${side === 'low' ? 'lower' : 'higher'} than target by ${+Math.abs(v - tv).toFixed(4)} (tol ${tol})`; }
      const hint = side ? r[side] || r.hint : ''; if (hint) note += ': ' + hint;
    }
    return { metric: name, value: v, min: r.min ?? null, max: r.max ?? null, tol, target: tv ?? null, status, note, fmt };
  });
}

/**
 * Ranges from approved frames: per numeric metric, [min - margin, max + margin] over the frames, margin = max(15 % of the
 * spread, the profile's tol / 2). Hints are kept from the profile. Use it on frames the user approved, so a WARN later
 * means "further off than anything approved", not "bad".
 */
export function calibrate(metricList, profile = 'day', note = '') {
  const base = PROFILES[profile], out = { _source: note || `calibrated from ${metricList.length} approved frame(s)` };
  for (const [name] of ROWS) {
    const vals = metricList.map((m) => m[name]).filter((v) => typeof v === 'number');
    if (!vals.length) continue;
    const lo = Math.min(...vals), hi = Math.max(...vals), tol = base[name]?.tol ?? 0, margin = Math.max(0.15 * (hi - lo), tol / 2, 1e-3);
    out[name] = { min: +(lo - margin).toFixed(4), max: +(hi + margin).toFixed(4) };
  }
  return out;
}

// ---------- parity, neutrality, motion stability ---------------------------------------------------------------------
/**
 * Pixel parity of two frames of the same size (RGB, 0-255): `maxDiff` (largest channel difference), `psnr` in dB
 * (99.99 when identical), `pctGt` (% of pixels whose largest channel difference is above `thr`), `mad` (mean absolute
 * channel difference). A speed-only change should read maxDiff 0, or rounding only (pctGt <= 0.004 %, PSNR >= 65 dB).
 * Thresholds adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies), prompt.md §4.
 */
export function imageDiff(a, b, { thr = 3 } = {}) {
  if (a.width !== b.width || a.height !== b.height) throw new Error(`size differs: ${a.width}x${a.height} vs ${b.width}x${b.height}`);
  const n = a.width * a.height; let maxDiff = 0, se = 0, sa = 0, gt = 0;
  for (let i = 0; i < n; i++) {
    let px = 0;
    for (let c = 0; c < 3; c++) { const d = Math.abs(a.data[3 * i + c] - b.data[3 * i + c]); se += d * d; sa += d; if (d > px) px = d; }
    if (px > maxDiff) maxDiff = px; if (px > thr) gt++;
  }
  const mse = se / (3 * n), psnr = mse === 0 ? 99.99 : Math.min(99.99, 10 * Math.log10((255 * 255) / mse));
  return { maxDiff, psnr: +psnr.toFixed(2), pctGt: +((gt / n) * 100).toFixed(4), mad: +(sa / (3 * n)).toFixed(3), thr };
}

/**
 * Neutrality of a frame: `grayMax` = largest channel spread max(R,G,B) - min(R,G,B) over all pixels, `nonGrayPx` =
 * pixels whose spread is above `tol` (2 levels allows 8-bit dithering). A strict-grey clay frame must read nonGrayPx 0;
 * a non-finite marker colour (magenta) counts too, so one number catches both a colour leak and NaN.
 */
export function grayStats(img, { tol = 2 } = {}) {
  const n = img.width * img.height; let grayMax = 0, nonGrayPx = 0;
  for (let i = 0; i < n; i++) {
    const r = img.data[3 * i], g = img.data[3 * i + 1], b = img.data[3 * i + 2], s = Math.max(r, g, b) - Math.min(r, g, b);
    if (s > grayMax) grayMax = s; if (s > tol) nonGrayPx++;
  }
  return { grayMax, nonGrayPx, nonGrayPct: +((nonGrayPx / n) * 100).toFixed(4) };
}

/**
 * Stability of frames taken while the camera steps by a small, equal angle (an orbit strip at fixed t). `mad1` = mean
 * absolute first difference (real parallax plus shimmer, 0-255); `mad2` = mean absolute second difference
 * |f[k-1] - 2 f[k] + f[k+1]|, which cancels motion that is smooth across the strip and keeps what flips from frame to
 * frame (thin features that alias, speckle); `pctD2` = % of pixels with a second difference above `thr`.
 * Method adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies): fur/FUR_REPORT.md
 * (2-degree camera-nudge MAD) and fibres/README.md (orbit strip, mean second temporal difference).
 */
export function orbitStability(frames, { thr = 24 } = {}) {
  if (frames.length < 2) throw new Error('need at least 2 frames');
  const { width: W, height: H } = frames[0], n = W * H, lum = frames.map((f) => {
    if (f.width !== W || f.height !== H) throw new Error('frames differ in size');
    const l = new Float32Array(n); for (let i = 0; i < n; i++) l[i] = 0.2126 * f.data[3 * i] + 0.7152 * f.data[3 * i + 1] + 0.0722 * f.data[3 * i + 2]; return l;
  });
  let s1 = 0, c1 = 0, s2 = 0, c2 = 0, g2 = 0;
  for (let k = 1; k < lum.length; k++) for (let i = 0; i < n; i++) { s1 += Math.abs(lum[k][i] - lum[k - 1][i]); c1++; }
  for (let k = 1; k + 1 < lum.length; k++) for (let i = 0; i < n; i++) { const d = Math.abs(lum[k - 1][i] - 2 * lum[k][i] + lum[k + 1][i]); s2 += d; c2++; if (d > thr) g2++; }
  return { frames: frames.length, mad1: +(s1 / c1).toFixed(3), mad2: c2 ? +(s2 / c2).toFixed(3) : null, pctD2: c2 ? +((g2 / c2) * 100).toFixed(3) : null, thr };
}
