// intro.js: DOM + Canvas 2D overlay shown before the scene. The shop name runs along an arched path (arc-length table,
// glyph angles quantised to 64 steps) with a sparking fringe (edge emitters from the title mask, precomputed curl field,
// Path2D batching by alpha level, frame-time governor), an "Enter" button in liquid chrome drawn per pixel in Canvas 2D
// (a night studio reflected through drifting capsule normals, no second WebGL context), and a scan reveal on Enter: a
// wavy circle opening from the shop door.
// Recipes: scenewright-procedural text-on-path, spark-fringe-2d, canvas-type.md §3–4, §8; scenewright-materials liquid-metal-bands;
// scenewright-procedural variants.md §13 (scan pulse, done here as an overlay mask).

// split into grapheme clusters after NFC, so a diacritic never becomes a glyph of its own on the curved path
const graphemes = (t) => { t = t.normalize('NFC'); return typeof Intl !== 'undefined' && Intl.Segmenter
  ? Array.from(new Intl.Segmenter('vi', { granularity: 'grapheme' }).segment(t), (x) => x.segment) : [...t]; };
const TITLE = 'Tiệm Đèn Lồng Hoài Phố';      // "Hoai Pho Lantern Shop" (Hoai Pho: an old name of Hoi An), invented shop
const SUBTITLE = 'A rainy night on the Hoi An riverside';
const STEPS = 64, TAU = Math.PI * 2;
const qa = a => Math.round(a / TAU * STEPS);   // angle bucket index
const LEVELS = 5;
const COLORS_HOT = Array.from({ length: LEVELS }, (_, i) => `rgba(255,236,190,${((i + 1) / LEVELS * 0.9).toFixed(3)})`);
const COLORS_WARM = Array.from({ length: LEVELS }, (_, i) => `rgba(255,${150 + i * 12},${70 + i * 10},${((i + 1) / LEVELS * 0.7).toFixed(3)})`);

function mulberry(a) { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }

function curlField(N, seed) {                     // tileable N×N curl of blurred noise
  let P = new Float32Array(N * N).map((_, i) => mulberry(seed * 7919 + i));
  const blur = (src, dx, dy) => { const out = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0;
      for (let k = -3; k <= 3; k++) s += src[((y + k * dy + N) % N) * N + (x + k * dx + N) % N];
      out[y * N + x] = s / 7; }
    return out; };
  for (let r = 0; r < 3; r++) P = blur(blur(P, 1, 0), 0, 1);
  let mn = Infinity, mx = -Infinity; for (const v of P) { mn = Math.min(mn, v); mx = Math.max(mx, v); }
  const F = new Float32Array(N * N * 2), id = (x, y) => ((y + N) % N) * N + (x + N) % N, sc = 1 / Math.max(1e-6, mx - mn);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    F[2 * id(x, y)] = (P[id(x, y + 1)] - P[id(x, y - 1)]) * 0.5 * sc * N * 0.1;
    F[2 * id(x, y) + 1] = -(P[id(x + 1, y)] - P[id(x - 1, y)]) * 0.5 * sc * N * 0.1;
  }
  return { F, N };
}
function sampleCurl(field, x, y, out) {           // bilinear, wrapping; x, y in cells
  const { F, N } = field;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const i = (xx, yy) => 2 * ((((yy % N) + N) % N) * N + (((xx % N) + N) % N));
  const a = i(x0, y0), b = i(x0 + 1, y0), c = i(x0, y0 + 1), d = i(x0 + 1, y0 + 1);
  out[0] = (F[a] * (1 - fx) + F[b] * fx) * (1 - fy) + (F[c] * (1 - fx) + F[d] * fx) * fy;
  out[1] = (F[a + 1] * (1 - fx) + F[b + 1] * fx) * (1 - fy) + (F[c + 1] * (1 - fx) + F[d + 1] * fx) * fy;
}

// ---------------------------------------------------------------- liquid chrome (Canvas 2D, per pixel)
// Round 7 (user: "does not look like metal; curved bands run along it on hover"): the band-contour field of rounds 1–6
// read as op-art / oil film. Chrome reads from a reflected environment seen through the shape's normals, so the fill is
// now a capsule height field (hemicylinder with round caps) whose normals reflect a code-built night studio: cool-white
// sky with a lantern's warm spot, a sharp horizon just under the label, warm dark ground, two hot specular dots, a dark
// scene behind the viewer's back that gives the dark rims (Fresnel toward the edge), a thin bright rim at the very edge.
// Liquidity: a slow low-amplitude drift of the normal field (three sines, gradient <= ~0.15) and a pointer dent
// (Gaussian in the height) bend the reflection; nothing is drawn as bands. Units are CSS px of the button's padding box.
const LM_F = 380;                                      // focal length: mild perspective, the reflection varies along the pill
const LM_Y0 = -0.77;                                   // horizon at r.y = sin(latitude): on the hemicylinder the line sits ~12 px under the centre
const LM_TINT = [1.0, 0.84, 0.61];                     // gold-chrome tint (linear), fits the warm page
const nrm3 = (x, y, z) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
const LM_LAN = nrm3(-0.20, 0.10, 0.97), LM_SP1 = nrm3(0.17, 0.52, 0.84), LM_SP2 = nrm3(0.70, 0.18, 0.69);
const LM_DRIFT = [[0.070, 0.050, 0.55, 0.8, 0.0], [-0.045, 0.085, -0.40, 0.65, 1.7], [0.115, -0.032, 0.31, 0.4, 4.1]]; // kx, ky, w, A(px), phase
const sstep = (a, b, v) => { const u = Math.min(1, Math.max(0, (v - a) / (b - a))); return u * u * (3 - 2 * u); };
function lmEnv(rx, ry, rz, fw, out) {                  // linear RGB of the studio in direction r; fw = pixel footprint in r.y
  const t = Math.min(1, Math.max(0, (ry - LM_Y0) / (1 - LM_Y0)));                  // 0 at the horizon .. 1 at the zenith
  const u1 = 1 - t, L = 0.11 + 1.3 * u1 * u1 * (0.7 + 0.3 * t);                  // white at the horizon, slate toward the top
  const ql = rx * LM_LAN[0] + ry * LM_LAN[1] + rz * LM_LAN[2], lan = ql > 0.9 ? Math.exp(55 * (ql - 1)) : 0;
  const sky0 = L * (1.0 - 0.22 * t) + 0.7 * lan, sky1 = L * (0.98 - 0.10 * t) + 0.36 * lan, sky2 = L * (0.94 + 0.10 * t) + 0.12 * lan;
  const s = Math.min(1, Math.max(0, (LM_Y0 - ry) / (1 + LM_Y0))), gl = s * s * s;   // ground: dark for ~3 px under the line, warm lit floor toward the bottom
  const gr0 = 0.016 + 0.30 * gl, gr1 = 0.010 + 0.14 * gl, gr2 = 0.007 + 0.055 * gl;
  const w = Math.max(fw, 0.003), d = ry - LM_Y0;
  const h0 = sstep(-w, w, d + 0.6 * fw), h1 = sstep(-w, w, d), h2 = sstep(-w, w, d - 0.6 * fw);   // <= 1 px dispersion at the line only
  let c0 = gr0 + (sky0 - gr0) * h0, c1 = gr1 + (sky1 - gr1) * h1, c2 = gr2 + (sky2 - gr2) * h2;
  const dk = 0.9 * sstep(-0.05, -0.6, rz);             // the dark night scene behind the viewer: dark rims toward the edge
  c0 += (0.035 - c0) * dk; c1 += (0.032 - c1) * dk; c2 += (0.04 - c2) * dk;
  out[0] = c0 * LM_TINT[0]; out[1] = c1 * LM_TINT[1]; out[2] = c2 * LM_TINT[2];
  const q1 = rx * LM_SP1[0] + ry * LM_SP1[1] + rz * LM_SP1[2], q2 = rx * LM_SP2[0] + ry * LM_SP2[1] + rz * LM_SP2[2];
  const sp = (q1 > 0.95 ? 2.6 * Math.exp(650 * (q1 - 1)) + 0.22 * Math.exp(70 * (q1 - 1)) : 0) + (q2 > 0.98 ? 1.8 * Math.exp(500 * (q2 - 1)) : 0);
  out[0] += sp; out[1] += sp * 0.95; out[2] += sp * 0.85;
  return out;
}
// bump gradient (d b / dx, d b / dy) of the drift + dent + click ripples at CSS point (x, y)
function lmBump(x, y, t, dent, out) {
  let gx = 0, gy = 0;
  for (const [kx, ky, w, A, ph] of LM_DRIFT) { const c = A * Math.cos(kx * x + ky * y + w * t + ph); gx += c * kx; gy += c * ky; }
  if (dent && dent.a > 0.001) {                        // b = -D a exp(-r²/σ²): a soft dent under the pointer
    const dx = x - dent.x, dy = y - dent.y, S2 = 15 * 15, gg = 2 * 7.5 * dent.a * Math.exp(-(dx * dx + dy * dy) / S2) / S2;
    gx += gg * dx; gy += gg * dy; }
  if (dent) for (const r of dent.ripples) {            // decaying ring from a click
    const dx = x - r.x, dy = y - r.y, rho = Math.sqrt(dx * dx + dy * dy) + 1e-3, k = Math.max(0, 1 - r.age / 1.1), u = (rho - 85 * r.age) / 6;
    const db = 2.6 * k * k * Math.exp(-u * u) * (-2 * u / 6); gx += db * dx / rho; gy += db * dy / rho; }
  out[0] = gx; out[1] = gy; return out;
}
// paint the button into `img` (ImageData, bw x bh buffer pixels covering a pw x ph CSS-px padding box)
export function lmPaint(img, pw, ph, t, dent, scratch) {
  const bw = img.width, bh = img.height, d8 = img.data, N = bw * bh;
  const sc = scratch.n === N ? scratch : Object.assign(scratch, { n: N, rx: new Float32Array(N), ry: new Float32Array(N),
    rz: new Float32Array(N), e: new Float32Array(N), edge: new Float32Array(N),
    gx: new Float32Array(((bw >> 1) + 2) * ((bh >> 1) + 2)), gy: new Float32Array(((bw >> 1) + 2) * ((bh >> 1) + 2)),
    lut: new Uint8Array(4096).map((_, i) => Math.round(Math.pow(i / 4095, 1 / 2.2) * 255)) });
  const R = ph / 2, Lh = pw / 2 - R, kx = pw / bw, ky = ph / bh, GX = (bw >> 1) + 2, GY = (bh >> 1) + 2, b2 = [0, 0], col = [0, 0, 0];
  for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) {        // smooth bump gradient every 2 buffer pixels
    lmBump((2 * i + 0.5) * kx - pw / 2, ph / 2 - (2 * j + 0.5) * ky, t, dent, b2); sc.gx[j * GX + i] = b2[0]; sc.gy[j * GX + i] = b2[1]; }
  for (let y = 0; y < bh; y++) { const Y = ph / 2 - (y + 0.5) * ky, j = y >> 1, fy = (y & 1) * 0.5;
    for (let x = 0; x < bw; x++) { const o = y * bw + x, X = (x + 0.5) * kx - pw / 2;
      const dx = X - Math.max(-Lh, Math.min(Lh, X)), rr = Math.sqrt(dx * dx + Y * Y);
      sc.edge[o] = R - rr;                                              // CSS px to the silhouette
      const q = Math.min(rr / R, 0.999), nz0 = Math.sqrt(1 - q * q), s = rr > 1e-6 ? q / rr : 0;
      const i = x >> 1, fx = (x & 1) * 0.5, g = j * GX + i;
      const gx = (sc.gx[g] * (1 - fx) + sc.gx[g + 1] * fx) * (1 - fy) + (sc.gx[g + GX] * (1 - fx) + sc.gx[g + GX + 1] * fx) * fy;
      const gy = (sc.gy[g] * (1 - fx) + sc.gy[g + 1] * fx) * (1 - fy) + (sc.gy[g + GX] * (1 - fx) + sc.gy[g + GX + 1] * fx) * fy;
      let nx = dx * s - gx * nz0, ny = Y * s - gy * nz0, nz = nz0;     // perturbation fades at the silhouette
      const nl = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz); nx *= nl; ny *= nl; nz *= nl;
      let vx = X / LM_F, vy = Y / LM_F, vz = -1; const vl = 1 / Math.sqrt(vx * vx + vy * vy + 1); vx *= vl; vy *= vl; vz = -vl;
      const vn = 2 * (vx * nx + vy * ny + vz * nz);
      const rx = vx - vn * nx, ry = vy - vn * ny, rz = vz - vn * nz;
      sc.rx[o] = rx; sc.ry[o] = ry; sc.rz[o] = rz; sc.e[o] = ry; } }
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const o = y * bw + x;
    const u = sc.e[y > 0 ? o - bw : o], dn = sc.e[y < bh - 1 ? o + bw : o], l = sc.e[x > 0 ? o - 1 : o], r = sc.e[x < bw - 1 ? o + 1 : o];
    const fw = 0.25 * Math.max(Math.abs(dn - u), Math.abs(r - l)) + 0.002;   // half a pixel, in r.y
    lmEnv(sc.rx[o], sc.ry[o], sc.rz[o], fw, col);
    const ed = sc.edge[o] / Math.max(kx, ky), rim = sstep(2.2, 0.4, ed);           // thin bright rim, ~1.5 buffer px
    col[0] += (0.62 - col[0]) * rim * 0.75; col[1] += (0.50 - col[1]) * rim * 0.75; col[2] += (0.34 - col[2]) * rim * 0.75;
    for (let c = 0; c < 3; c++) { let v = col[c]; if (v > 0.8) v = 0.8 + 0.2 * (1 - Math.exp(-(v - 0.8) / 0.2));   // soft shoulder
      d8[o * 4 + c] = sc.lut[Math.max(0, Math.min(4095, (v * 4095) | 0))]; }
    d8[o * 4 + 3] = 255; }
  return img;
}

// ---------------------------------------------------------------- module
export async function create(ctx) {
  const { THREE } = ctx;
  const params = ctx.params || new URLSearchParams(location.search);
  const skip = params.get('skipIntro') === '1';
  const state = { entered: skip, reveal: skip ? 'instant' : (ctx.reduced ? 'instant' : 'scan'), buckets: 0, progress: skip ? 1 : 0 };
  let seenEnter = false;
  const offEnter = ctx.events?.on?.('enter', () => { seenEnter = true; });
  if (skip) {
    let first = true;
    return {
      update() { if (first) { first = false; if (!seenEnter) ctx.events?.emit?.('enter', { skipped: true }); } },
      check() { return { textGlyphAngleBuckets: 0, reveal: state.reveal, entered: true, introSkipped: true }; },
      dispose() { if (typeof offEnter === 'function') offEnter(); },
    };
  }

  // ---------- DOM
  const root = document.createElement('div');
  root.className = 'tb-intro';
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Intro');
  // veil lets the scene through (round 2): the canvas paints ~45–60 % dark, the root adds a slight blur of the scene
  root.style.cssText = 'position:fixed;inset:0;z-index:40;touch-action:manipulation;user-select:none;'
    + '-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);transition:backdrop-filter .4s,-webkit-backdrop-filter .4s;';
  const css = document.createElement('style');
  css.textContent = `
.tb-intro .tb-enter{position:absolute;left:50%;transform:translateX(-50%);width:200px;height:56px;padding:0;border:1px solid rgba(255,214,160,.55);
  border-radius:28px;overflow:hidden;cursor:pointer;background:#d6b47c;outline:none;
  box-shadow:0 0 0 1px rgba(40,24,10,.6),0 0 18px 2px rgba(255,170,90,.42),0 0 48px 6px rgba(255,140,60,.22),0 8px 22px rgba(0,0,0,.5);
  transition:box-shadow .25s,transform .25s;}
.tb-intro .tb-enter:hover{transform:translateX(-50%) scale(1.035);
  box-shadow:0 0 0 1px rgba(40,24,10,.6),0 0 24px 4px rgba(255,180,100,.6),0 0 64px 10px rgba(255,150,70,.32),0 8px 22px rgba(0,0,0,.5);}
.tb-intro .tb-enter:focus-visible{box-shadow:0 0 0 1px rgba(40,24,10,.6),0 0 0 4px rgba(255,226,180,.85),0 0 24px 4px rgba(255,180,100,.55),0 8px 22px rgba(0,0,0,.5);}
.tb-intro .tb-enter span{position:relative;display:block;font:700 21px/53px system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.16em;
  padding-left:.16em;color:#14110d;text-shadow:0 0 2px rgba(255,250,240,.95),0 0 7px rgba(255,246,230,.85),0 1px 0 rgba(255,255,255,.8);}
@media (prefers-reduced-motion:reduce){.tb-intro .tb-enter,.tb-intro .tb-enter:hover{transition:none;transform:translateX(-50%);}}`;
  const cv = document.createElement('canvas');
  cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
  cv.setAttribute('aria-hidden', 'true');
  const h1 = document.createElement('h1'); h1.textContent = TITLE;                 // for screen readers; drawn on canvas
  h1.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);margin:0;';
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'tb-enter';
  const bc = document.createElement('canvas'); bc.width = 200; bc.height = 56;
  bc.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
  bc.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span'); label.textContent = 'Enter';
  btn.append(bc, label);
  const sub = document.createElement('p'); sub.textContent = SUBTITLE;
  sub.style.cssText = 'position:absolute;left:0;right:0;margin:0;padding:0 16px;text-align:center;color:rgba(255,232,192,.96);'
    + 'font:400 20px/1.4 "Times New Roman",Cambria,"Palatino Linotype","Noto Serif",serif;letter-spacing:.05em;'
    + 'text-shadow:0 1px 2px rgba(0,0,0,.9),0 0 14px rgba(4,8,18,.85);';
  const hint = document.createElement('p'); hint.textContent = 'Sound starts on Enter · drag to look around · click things in the shop';
  hint.style.cssText = 'position:absolute;left:0;right:0;bottom:22px;margin:0;padding:0 16px;text-align:center;color:rgba(244,247,252,.98);'
    + 'font:500 18px/1.4 system-ui,sans-serif;letter-spacing:.01em;text-shadow:0 1px 2px rgba(0,0,0,.95),0 0 10px rgba(4,8,18,.9);';   // round 4: 16 -> 18 px, brighter
  root.append(css, cv, h1, sub, btn, hint);
  document.body.appendChild(root);
  const g = cv.getContext('2d');
  const bg = bc.getContext('2d');

  // ---------- layout (title path, glyph placement, baked title, emitters)
  let W = 0, H = 0, dpr = 1, titleC = null, emit = null, glyphs = [], titleTop = 0, titleBottom = 0;
  function layout() {
    W = Math.max(1, innerWidth); H = Math.max(1, innerHeight); dpr = Math.min(devicePixelRatio || 1, 1.5);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    const fs = Math.round(Math.max(22, Math.min(80, W / 16, H / 7.5)));
    const font = `600 ${fs}px "Times New Roman", Cambria, "Palatino Linotype", "Noto Serif", "DejaVu Serif", serif`;   // round 8: fonts with full Vietnamese coverage first; Georgia lacks the double-diacritic letters (ồ, ố) and the browser composed them from a fallback as "lô` ng"
    g.font = font;
    const chars = graphemes(TITLE), adv = chars.map(c => g.measureText(c).width), spacing = fs * 0.04;
    const textLen = adv.reduce((s, a) => s + a + spacing, -spacing);
    // arched path: cubic Bézier, sampled once into an arc-length table
    const cx = W / 2, y0 = Math.max(fs * 1.6, H * 0.36), span = Math.min(W * 0.47, textLen * 0.6), lift = Math.min(fs * 1.1, span * 0.3);
    const P = [[cx - span, y0 + lift * 0.35], [cx - span * 0.45, y0 - lift], [cx + span * 0.45, y0 - lift], [cx + span, y0 + lift * 0.35]];
    const pts = [], len = [0];
    for (let i = 0; i <= 600; i++) { const t = i / 600, u = 1 - t;
      const x = u * u * u * P[0][0] + 3 * u * u * t * P[1][0] + 3 * u * t * t * P[2][0] + t * t * t * P[3][0];
      const y = u * u * u * P[0][1] + 3 * u * u * t * P[1][1] + 3 * u * t * t * P[2][1] + t * t * t * P[3][1];
      if (pts.length) len.push(len[len.length - 1] + Math.hypot(x - pts[pts.length - 1][0], y - pts[pts.length - 1][1]));
      pts.push([x, y]); }
    const total = len[len.length - 1];
    const at = d => { let lo = 0, hi = len.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (len[m] < d) lo = m; else hi = m; }
      const a = pts[lo], b = pts[hi], t = (d - len[lo]) / Math.max(1e-6, len[hi] - len[lo]);
      return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) }; };
    const scale = Math.min(1, total * 0.96 / textLen);          // fits on very narrow screens
    let d = (total - textLen * scale) / 2; glyphs = []; const used = new Set();
    chars.forEach((c, i) => { const p = at(Math.min(total, d + adv[i] * scale / 2)); const qi = qa(p.ang); used.add(((qi % STEPS) + STEPS) % STEPS);
      glyphs.push({ c, x: p.x, y: p.y, ang: qi * TAU / STEPS, w: adv[i] }); d += (adv[i] + spacing) * scale; });
    state.buckets = used.size;
    titleTop = y0 - lift - fs * 1.3; titleBottom = y0 + lift * 0.35 + fs * 0.5;
    // bake the title (glow, then a warm metallic fill)
    titleC = document.createElement('canvas'); titleC.width = cv.width; titleC.height = cv.height;
    const tg = titleC.getContext('2d');
    const drawGlyphs = (G, fill, sc = dpr, ox = 0, oy = 0) => { G.font = font; G.textAlign = 'center'; G.textBaseline = 'alphabetic';
      for (const q of glyphs) { G.setTransform(sc, 0, 0, sc, -ox * sc, -oy * sc); G.translate(q.x, q.y); G.rotate(q.ang);
        G.scale(scale, scale); G.fillStyle = fill; G.fillText(q.c, 0, 0); }
      G.setTransform(1, 0, 0, 1, 0, 0); };
    tg.save(); tg.shadowColor = 'rgba(255,150,60,.75)'; tg.shadowBlur = fs * 0.5 * dpr; drawGlyphs(tg, 'rgba(255,170,80,.9)'); tg.restore();
    const grad = tg.createLinearGradient(0, titleTop * dpr, 0, titleBottom * dpr);
    grad.addColorStop(0, '#fff3cf'); grad.addColorStop(0.55, '#ffc76a'); grad.addColorStop(1, '#d9772e');
    drawGlyphs(tg, grad);
    // edge emitters from the title mask, built at drawn (CSS) size
    const bx = 0, by = Math.max(0, Math.floor(titleTop - 10)), bw = Math.ceil(W), bh = Math.min(Math.ceil(titleBottom + 10) - by, Math.ceil(H) - by);
    const mc = document.createElement('canvas'); mc.width = bw; mc.height = Math.max(1, bh);
    const mg = mc.getContext('2d', { willReadFrequently: true });
    mg.filter = 'blur(1.5px)';
    drawGlyphs(mg, '#fff', 1, bx, by);
    const img = mg.getImageData(0, 0, mc.width, mc.height).data;
    const ex = [], ey = [], enx = [], eny = [], cdf = [];
    let acc = 0;
    const A = (x, y) => img[(y * mc.width + x) * 4 + 3] / 255;
    for (let y = 1; y < mc.height - 1; y++) for (let x = 1; x < mc.width - 1; x++) {
      const gx = (A(x + 1, y) - A(x - 1, y)) * 0.5, gy = (A(x, y + 1) - A(x, y - 1)) * 0.5, m = Math.hypot(gx, gy);
      if (m > 0.12) { ex.push(x + bx); ey.push(y + by); enx.push(-gx / m); eny.push(-gy / m); acc += m; cdf.push(acc); }
    }
    emit = { x: Float32Array.from(ex), y: Float32Array.from(ey), nx: Float32Array.from(enx), ny: Float32Array.from(eny), cdf: Float32Array.from(cdf) };
    // DOM positions
    sub.style.top = `${Math.round(titleBottom + 8)}px`;
    btn.style.top = `${Math.round(Math.min(H - 120, titleBottom + 74))}px`;
  }
  layout();
  let resizeT = 0;
  const onResize = () => { clearTimeout(resizeT); resizeT = setTimeout(() => { layout(); if (ctx.reduced) drawFrame(0); }, 120); };
  addEventListener('resize', onResize);

  // ---------- sparks
  const seed = (ctx.seed ?? 11) | 0; let rs = seed * 101 + 7;
  const rnd = () => mulberry(rs++);                 // own stream: the shared ctx.rng stays untouched for other modules
  const field = curlField(128, seed);
  const qMax = { low: 900, med: 1600, high: 2400 }[ctx.q] || 1600;
  const MAXP = 2400;
  const px = new Float32Array(MAXP), py = new Float32Array(MAXP), vx = new Float32Array(MAXP), vy = new Float32Array(MAXP),
    age = new Float32Array(MAXP), life = new Float32Array(MAXP), pin = new Uint8Array(MAXP), alive = new Uint8Array(MAXP),
    tnx = new Float32Array(MAXP), tny = new Float32Array(MAXP);
  let target = qMax, live = 0, spawnAcc = 0, simT = 0;
  const cv2 = [0, 0], cv3 = [0, 0];
  function pickEmitter() { const c = emit.cdf; if (!c.length) return -1; const r = rnd() * c[c.length - 1]; let lo = 0, hi = c.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (c[m] < r) lo = m + 1; else hi = m; } return lo; }
  const free = Array.from({ length: MAXP }, (_, i) => MAXP - 1 - i);
  function spawn() {
    const e = pickEmitter(); if (e < 0 || !free.length) return;
    { const i = free.pop();
      alive[i] = 1; age[i] = 0; px[i] = emit.x[e]; py[i] = emit.y[e]; tnx[i] = emit.nx[e]; tny[i] = emit.ny[e];
      pin[i] = rnd() < 0.3 ? 1 : 0;
      if (pin[i]) { life[i] = 0.3 + rnd() * 0.5; const s = (rnd() < 0.5 ? -1 : 1) * (10 + rnd() * 14); vx[i] = -tny[i] * s; vy[i] = tnx[i] * s; }
      else { life[i] = 0.5 + rnd() * 1.1; const s = 18 + rnd() * 40; vx[i] = tnx[i] * s; vy[i] = tny[i] * s - 10; }
      live++; return;
    }
  }
  function stepSparks(dt, fading) {
    simT += dt;
    const meanLife = 0.3 * 0.55 + 0.7 * 1.05;
    if (!fading) { spawnAcc += dt * target / meanLife; while (spawnAcc >= 1 && live < target) { spawn(); spawnAcc -= 1; } if (spawnAcc > 4) spawnAcc = 4; }
    const o1x = simT * 3.1, o1y = simT * 5.3, o2x = -simT * 4.7, o2y = simT * 2.2;
    for (let i = 0; i < MAXP; i++) {
      if (!alive[i]) continue;
      age[i] += dt; if (age[i] >= life[i]) { alive[i] = 0; live--; free.push(i); continue; }
      sampleCurl(field, px[i] / 6 + o1x, py[i] / 6 + o1y, cv2); sampleCurl(field, px[i] / 2.6 + o2x, py[i] / 2.6 + o2y, cv3);
      const cx = cv2[0] + 0.45 * cv3[0], cy = cv2[1] + 0.45 * cv3[1];
      if (pin[i]) { px[i] += (vx[i] + cx * 8) * dt; py[i] += (vy[i] + cy * 8) * dt; }
      else { vx[i] += cx * 260 * dt - vx[i] * 0.9 * dt; vy[i] += (cy * 260 - 38) * dt - vy[i] * 0.9 * dt; px[i] += vx[i] * dt; py[i] += vy[i] * dt; }
    }
  }
  const paths = Array.from({ length: LEVELS * 2 }, () => null);
  function drawSparks(alphaMul) {
    for (let k = 0; k < paths.length; k++) paths[k] = new Path2D();
    for (let i = 0; i < MAXP; i++) {
      if (!alive[i]) continue;
      const f = 1 - age[i] / life[i], lvl = Math.min(LEVELS - 1, Math.floor(f * alphaMul * LEVELS));
      if (lvl < 0) continue;
      const hot = f > 0.7 || pin[i] ? 0 : 1, p = paths[hot * LEVELS + lvl];
      const sl = pin[i] ? 0.05 : 0.035;
      p.moveTo(px[i], py[i]); p.lineTo(px[i] - vx[i] * sl, py[i] - vy[i] * sl);
    }
    g.save(); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    for (let k = 0; k < paths.length; k++) { const hot = k >= LEVELS ? 1 : 0, lvl = k % LEVELS;
      g.lineWidth = hot ? 1.1 : 1.5; g.strokeStyle = hot ? COLORS_WARM[lvl] : COLORS_HOT[lvl]; g.stroke(paths[k]); }
    g.restore();
  }
  // warm-up: the fringe never starts empty
  if (!ctx.reduced) for (let i = 0; i < 30; i++) stepSparks(1 / 30, false);

  // ---------- liquid-chrome button (round 7: reflection through capsule normals, see lmPaint)
  const dent = { x: 0, y: 0, a: 0, aT: 0, ripples: [] };
  let lmT = 0, lmAcc = 1, lmDirty = true;
  // buffer = the padding box in CSS px (the browser upscales smoothly at DPR > 1); ~6 ms per paint in Node at 198 x 54
  const PW = btn.clientWidth || 198, PH = btn.clientHeight || 54;
  bc.width = PW; bc.height = PH;
  const lmImg = bg.createImageData(PW, PH), lmScratch = {};
  let lmMs = 0;
  function drawButton() { const t0 = performance.now(); lmPaint(lmImg, PW, PH, lmT, dent, lmScratch); bg.putImageData(lmImg, 0, 0);
    lmMs += (performance.now() - t0 - lmMs) * 0.1; lmDirty = false; }
  // pointer in CSS px from the pill centre, y up (divides out the hover scale)
  const bpos = e => { const r = bc.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width - 0.5) * PW, y: (0.5 - (e.clientY - r.top) / r.height) * PH }; };
  const onMove = e => { const p = bpos(e); dent.x = p.x; dent.y = p.y; dent.aT = 1; if (ctx.reduced) dent.a = 1; lmDirty = true; };
  const onLeave = () => { dent.aT = 0; if (ctx.reduced) dent.a = 0; lmDirty = true; };
  const onDown = e => { if (ctx.reduced) return; const p = bpos(e); dent.ripples.push({ x: p.x, y: p.y, age: 0 }); if (dent.ripples.length > 4) dent.ripples.shift(); };
  btn.addEventListener('pointermove', onMove); btn.addEventListener('pointerleave', onLeave); btn.addEventListener('pointerdown', onDown);

  // ---------- door position on screen (scan origin)
  function doorScreen() {
    const f = ctx.layout?.lanternShop?.front;
    const v = new THREE.Vector3(-0.5, 1.1, -4);
    if (f && f.isBox3) { f.getCenter(v); v.y = Math.min(f.max.y, f.min.y + 1.1); v.z = f.max.z; }
    const cam = ctx.camera; cam.updateMatrixWorld(); v.project(cam);
    const behind = v.z > 1;
    return { x: Math.min(W, Math.max(0, (v.x * 0.5 + 0.5) * W)), y: Math.min(H, Math.max(0, (0.5 - v.y * 0.5) * H)), behind };
  }

  // ---------- frame drawing
  let revealT = -1, door = null, done = false, fadeUI = 0;
  function backdrop(alpha) {
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, cv.width, cv.height);
    const rg = g.createRadialGradient(cv.width / 2, cv.height * 0.42, 0, cv.width / 2, cv.height * 0.42, Math.hypot(cv.width, cv.height) * 0.6);
    // round 2: 0.90/0.985 hid the scene; now ~0.42 in the middle to ~0.62 at the corners, plus a soft darker band behind
    // the title and button so they keep their contrast while the lanterns glow through around them
    rg.addColorStop(0, `rgba(12,22,40,${0.42 * alpha})`); rg.addColorStop(1, `rgba(5,8,16,${0.62 * alpha})`);
    g.fillStyle = rg; g.fillRect(0, 0, cv.width, cv.height);
    const t0 = Math.max(0, titleTop * dpr), t1 = Math.min(cv.height, (titleBottom + 150) * dpr);
    const band = g.createLinearGradient(0, t0, 0, t1);
    band.addColorStop(0, 'rgba(5,8,16,0)'); band.addColorStop(0.35, `rgba(5,8,16,${0.22 * alpha})`);
    band.addColorStop(0.7, `rgba(5,8,16,${0.22 * alpha})`); band.addColorStop(1, 'rgba(5,8,16,0)');
    g.fillStyle = band; g.fillRect(0, t0, cv.width, t1 - t0);
    // round 3: soft elliptical scrims behind the subtitle and the hint (lit shop fronts and lanterns sit right behind them)
    const scrim = (cx, cy, rx, ry, a) => {
      g.save(); g.translate(cx * dpr, cy * dpr); g.scale(rx * dpr, ry * dpr);
      const sg = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      sg.addColorStop(0, `rgba(4,6,12,${a * alpha})`); sg.addColorStop(0.55, `rgba(4,6,12,${a * 0.7 * alpha})`); sg.addColorStop(1, 'rgba(4,6,12,0)');
      g.fillStyle = sg; g.fillRect(-1, -1, 2, 2); g.restore();
    };
    // round 4: a warm window cut into the veil behind the title (the lantern rows sit there): the veil keeps ~45 % of its
    // darkness at the centre, tinted warm, so the lanterns glow through; the title keeps its own glow for contrast
    g.save(); g.translate(W / 2 * dpr, (titleTop + titleBottom) / 2 * dpr + 10 * dpr);
    g.scale(Math.min(W * 0.52, 620) * dpr, Math.max(90, (titleBottom - titleTop) * 1.25) * dpr);
    const win = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    win.addColorStop(0, `rgba(0,0,0,${0.55 * alpha})`); win.addColorStop(0.5, `rgba(0,0,0,${0.4 * alpha})`); win.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = win; g.fillRect(-1, -1, 2, 2);
    const warm = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    warm.addColorStop(0, `rgba(255,170,90,${0.07 * alpha})`); warm.addColorStop(1, 'rgba(255,170,90,0)');
    g.globalCompositeOperation = 'source-over'; g.fillStyle = warm; g.fillRect(-1, -1, 2, 2); g.restore();
    scrim(W / 2, titleBottom + 8 + 14, Math.min(W * 0.5, 360), 34, 0.55);
    scrim(W / 2, H - 22 - 13, Math.min(W * 0.5, 400), 34, 0.72);
  }
  function drawFrame(dt) {
    if (revealT < 0) {
      backdrop(1);
      g.drawImage(titleC, 0, 0);
      if (!ctx.reduced) drawSparks(1);
      return;
    }
    // scan reveal: dark veil with a wavy circular hole opening from the shop door, bright rim at the front
    const D = 1.9, p = Math.min(1, revealT / D), e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
    const Rmax = Math.hypot(Math.max(door.x, W - door.x), Math.max(door.y, H - door.y)) + 90, R = e * Rmax;
    backdrop(1);
    const ui = Math.max(0, 1 - revealT / 0.45);
    if (ui > 0) { g.globalAlpha = ui; g.drawImage(titleC, 0, 0); g.globalAlpha = 1; }
    drawSparks(Math.max(0.2, ui));
    g.save(); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const poly = new Path2D(), amp = Math.min(30, R * 0.18), n = 160;
    for (let i = 0; i <= n; i++) { const a = i / n * TAU;
      const r = Math.max(0, R + amp * (0.6 * Math.sin(5 * a + revealT * 3.0) + 0.4 * Math.sin(11 * a - revealT * 5.0)));
      const x = door.x + Math.cos(a) * r, y = door.y + Math.sin(a) * r; if (i) poly.lineTo(x, y); else poly.moveTo(x, y); }
    poly.closePath();
    g.globalCompositeOperation = 'destination-out'; g.shadowColor = 'rgba(0,0,0,1)'; g.shadowBlur = 28 * dpr; g.fillStyle = '#000'; g.fill(poly);
    g.shadowBlur = 0; g.globalCompositeOperation = 'lighter';
    const rim = Math.max(0, 1 - p * 0.9);
    g.lineJoin = 'round';
    g.strokeStyle = `rgba(90,200,210,${(0.16 * rim).toFixed(3)})`; g.lineWidth = 16; g.stroke(poly);
    g.strokeStyle = `rgba(255,200,120,${(0.85 * rim).toFixed(3)})`; g.lineWidth = 2.5; g.stroke(poly);
    g.restore();
    fadeUI = ui;
  }
  drawFrame(0);
  drawButton();

  function finish() {
    if (done) return; done = true; state.progress = 1;
    root.remove();
  }
  function onEnter() {
    if (state.entered) return;
    state.entered = true;
    btn.disabled = true; root.style.pointerEvents = 'none';
    try { ctx.events?.emit?.('enter', {}); } catch (err) { console.warn('[intro] enter listener failed', err); }
    if (ctx.reduced) { state.reveal = 'instant'; finish(); return; }
    state.reveal = 'scan'; door = doorScreen(); revealT = 0;
    root.style.backdropFilter = root.style.webkitBackdropFilter = 'none';   // the opening hole shows the sharp scene
    btn.style.transition = 'opacity .35s'; btn.style.opacity = '0'; sub.style.transition = hint.style.transition = 'opacity .35s';
    sub.style.opacity = hint.style.opacity = '0';
  }
  btn.addEventListener('click', onEnter);
  try { btn.focus({ preventScroll: true }); } catch { /* ignore */ }

  // governor
  let ftAcc = 0, ftN = 0, lastNow = performance.now();

  return {
    update(dt) {
      if (done) return;
      const now = performance.now(); ftAcc += now - lastNow; ftN++; lastNow = now;
      if (ftAcc > 1000) { const avg = ftAcc / ftN;
        if (avg > 22) target = Math.max(300, Math.floor(target * 0.8)); else if (avg < 14) target = Math.min(qMax, Math.ceil(target * 1.05));
        ftAcc = 0; ftN = 0; }
      if (ctx.reduced && revealT >= 0) { finish(); return; }
      if (revealT >= 0) { revealT += dt; state.progress = Math.min(1, revealT / 1.9); if (revealT > 1.9 + 0.1) { finish(); return; } }
      if (!ctx.reduced) stepSparks(dt, revealT >= 0);
      drawFrame(dt);
      // button: drift repaints at 15 Hz (slow motion), the pointer dent and ripples at 30 Hz; reduced motion: no drift,
      // the dent still follows the pointer (snapped, repainted on pointer events)
      if (revealT < 0) {
        if (!ctx.reduced) { lmT += dt; dent.a += (dent.aT - dent.a) * (1 - Math.pow(0.002, dt));
          for (const r of dent.ripples) r.age += dt; dent.ripples = dent.ripples.filter(r => r.age < 1.1); }
        const active = dent.a > 0.01 || dent.aT > 0 || dent.ripples.length > 0;
        lmAcc += dt;
        if ((!ctx.reduced && lmAcc >= (active ? 1 / 30 : 1 / 15)) || (ctx.reduced && lmDirty)) { lmAcc = 0; drawButton(); }
      }
    },
    check() {
      return { textGlyphAngleBuckets: state.buckets, reveal: state.reveal, entered: state.entered, revealProgress: +state.progress.toFixed(3),
        sparks: live, sparkTarget: target, emitters: emit ? emit.x.length : 0, introVisible: !done, buttonPaintMs: +lmMs.toFixed(2) };
    },
    enter: onEnter,                                     // for tests: window.__intro?.enter()
    dispose() {
      removeEventListener('resize', onResize); clearTimeout(resizeT);
      btn.removeEventListener('click', onEnter); btn.removeEventListener('pointermove', onMove);
      btn.removeEventListener('pointerleave', onLeave); btn.removeEventListener('pointerdown', onDown);
      if (typeof offEnter === 'function') offEnter();
      root.remove(); titleC = null;
    },
  };
}
