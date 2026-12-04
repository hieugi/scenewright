// screens.js: the CRT TV on the back shelf of the lantern shop (pixel-art river loop, CRT pass into a render target used
// as the screen's emissive map) and the far-bank café sign (Canvas 2D neon, baked glow layers, dirty-rectangle flicker).
// Recipes: scenewright-procedural crt-screen, pixel-art-dither, neon-sign-2d; canvas-type.md §9.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PIX_W = 160, PIX_H = 120;          // art pixels (one buffer pixel = one art pixel)
const CRT_W = 512, CRT_H = 384;          // CRT pass target: 0.197 M pixels
const NEON_W = 512, NEON_H = 256;        // sign canvas, 4 m x 2 m
const NEON_MAX_UPS = 12;                 // uploads per second cap

function anchorPoint(THREE, a, fallback) {
  if (!a) return fallback.clone();
  if (a.isVector3) return a.clone();
  if (a.isBox3) { const c = new THREE.Vector3(); a.getCenter(c); c.y = a.max.y; return c; }
  if (a.isObject3D) { a.updateWorldMatrix(true, false); return a.getWorldPosition(new THREE.Vector3()); }
  if (Array.isArray(a) && a.length >= 3) return new THREE.Vector3(a[0], a[1], a[2]);
  if (a.position) return anchorPoint(THREE, a.position, fallback);
  if (a.top) return anchorPoint(THREE, a.top, fallback);
  if (a.box) return anchorPoint(THREE, a.box, fallback);
  if (typeof a.x === 'number') return new THREE.Vector3(a.x, a.y ?? fallback.y, a.z ?? fallback.z);
  return fallback.clone();
}
function anchorFacing(THREE, a, fallback) {
  const n = a && (a.normal || a.facing || a.dir);
  if (n && typeof n.x === 'number') return new THREE.Vector3(n.x, 0, n.z).normalize();
  return fallback.clone();
}
function pick(ctx, objs) {
  const p = ctx.pointer; if (!p) return null;
  let h = null;
  try { h = p.hit ? p.hit(objs) : null; } catch { h = null; }
  if (h == null && p.ray && p.ray.intersectObjects) { try { h = p.ray.intersectObjects(objs, true); } catch { h = null; } }
  if (Array.isArray(h)) h = h[0] || null;
  return h && h.object ? h : null;
}

// ---------------------------------------------------------------- pixel art (GLSL3, art pixels from gl_FragCoord)
const FS_PIX = /* glsl */`
precision highp float; precision highp int;
uniform float uTime; uniform int uChan; uniform float uOsd; uniform vec3 uPal[10];
float h21(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float h11(float n){ return h21(vec2(n, n * 0.37 + 11.0)); }
float bayer4(ivec2 p){ p &= 3; int a = p.x ^ p.y, b = p.y;
  int v = ((a & 1) << 3) | ((b & 1) << 2) | (((a >> 1) & 1) << 1) | ((b >> 1) & 1); return (float(v) + 0.5) / 16.0; }
float segD(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
int glyph(int ch){ // 3x5 bitmaps, rows top first
  if (ch == 0) return 31015; if (ch == 1) return 23533; if (ch == 2) return 11415; if (ch == 3) return 29671; return 29647; }
bool osdBit(int ch, ivec2 q){ if (q.x < 0 || q.x > 2 || q.y < 0 || q.y > 4) return false;
  int row = 4 - q.y; return ((glyph(ch) >> ((4 - row) * 3 + (2 - q.x))) & 1) == 1; }

int riverScene(vec2 p, float th, float t){
  int idx;
  float hz = 64.0;
  if (p.y >= hz) {                                       // sky: brighter toward the town glow at the horizon
    float f = 1.0 - clamp((p.y - hz) / 56.0, 0.0, 1.0);
    idx = int(clamp(floor(f * f * 2.6 + th), 0.0, 3.0));
    if (p.y > 86.0 && h21(p) > 0.992 && fract(h21(p + 3.0) + floor(t * 1.5) * 0.37) > 0.3) idx = 9;
    vec2 m = p - vec2(126.0, 100.0);
    if (length(m) < 6.5 && length(m - vec2(2.5, 1.5)) > 5.2) idx = 7;
    // far bank skyline
    float blk = floor(p.x / 9.0), lx = mod(p.x, 9.0), hb = h11(blk + 3.0);
    float top = hz + 3.0 + floor(hb * 6.0) + max(0.0, 2.5 - abs(lx - 4.0)) * step(0.4, hb);
    if (p.y < top) { idx = 0;
      if (lx > 2.0 && lx < 5.0 && p.y > hz + 1.0 && p.y < hz + 3.0 && h11(blk + 17.0) > 0.45) idx = 6; }
  } else {                                               // river
    float f = 0.32 + 0.22 * sin(p.y * 0.9 + t * 1.6 + sin(p.x * 0.07 + t * 0.4) * 1.5) * (1.0 - (hz - p.y) / 80.0);
    f *= 1.0 - 0.6 * (hz - p.y) / hz;
    idx = int(clamp(floor(f * 2.0 + th), 0.0, 2.0));
    float blk = floor(p.x / 9.0), lx = mod(p.x, 9.0);
    float br = h21(vec2(floor(p.x), floor((p.y + t * 5.0) / 2.0)));
    if (lx > 2.0 && lx < 5.0 && h11(blk + 17.0) > 0.45 && hz - p.y < 22.0 && br > 0.45 + (hz - p.y) / 40.0) idx = 6;
    if (p.x > 120.0 && p.x < 133.0 && hz - p.y < 40.0 && br > 0.55 + (hz - p.y) / 70.0) idx = 9;
  }
  // floating flower lanterns
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    float lxp = mod(h11(fi + 40.0) * 190.0 - t * (2.0 + h11(fi) * 2.0), 190.0) - 15.0;
    float lyp = 6.0 + fi * 7.5 + floor(sin(t * 1.3 + fi) * 0.8);
    vec2 q = p - vec2(floor(lxp), lyp);
    if (q.y >= 0.0 && q.y <= 1.0 && q.x >= -1.0 && q.x <= 1.0) idx = (q.x == 0.0 && q.y == 1.0) ? 7 : 6;
    if (q.y < 0.0 && q.y > -5.0 && abs(q.x) < 0.6 && th < 0.75 + q.y * 0.15) idx = 5;
  }
  // the rowing boat (bow toward +x), with its reflection
  float bx = floor(mod(t * 9.0, 230.0) - 35.0), by = 30.0 + floor(sin(t * 2.0) * 0.8 + 0.5);
  for (int k = 0; k < 2; k++) {
    vec2 q = p - vec2(bx, by);
    bool refl = k == 1;
    if (refl) { q.y = -q.y - 1.0; q.x += floor(sin(p.y * 1.3 + t * 4.0) * 1.2); if (q.y < 0.0) continue; }
    float ax = abs(q.x);
    float bot = max(0.0, ax - 8.0) * 0.55;
    float lip = 4.0 + (ax > 10.0 ? 1.0 : 0.0) + (ax > 12.5 ? 1.0 : 0.0);
    bool hull = ax <= 14.0 && q.y >= bot && q.y <= lip;
    int c = -1;
    if (hull) c = (q.y >= lip - 1.0) ? 9 : 4;
    if (hull && q.x >= 10.0 && q.x <= 11.0 && q.y == 3.0) c = (q.x == 10.0) ? 7 : 0;
    if (q.x >= -8.0 && q.x <= -6.0 && q.y > lip && q.y <= lip + 4.0) c = 3;                 // rower
    if (q.y >= 9.0 && q.y <= 11.0 && abs(q.x + 7.0) <= (11.5 - q.y) * 1.6) c = 7;           // non la hat
    float a = -2.0 + 0.35 * sin(t * 2.2);
    if (segD(q, vec2(-6.0, 7.0), vec2(-6.0, 7.0) + vec2(cos(a), sin(a)) * 11.0) < 0.6) c = 4; // oar
    if (q.x == 12.0 && q.y > lip && q.y < 9.0) c = 4;                                         // lantern pole
    if (q.x >= 12.0 && q.x <= 13.0 && q.y >= 9.0 && q.y <= 10.0) c = (q.x == 12.0 && q.y == 9.0) ? 6 : 5;
    float gd = length(q - vec2(12.5, 9.5));
    if (c < 0 && gd < 5.0 && th < (1.0 - gd / 5.0) * 0.45) c = 5;                             // dithered glow
    if (c >= 0) idx = refl ? (c == 5 || c == 6 ? 5 : 0) : c;
  }
  return idx;
}
int rainScene(vec2 p, float th, float t){
  float f = 0.25 + 0.2 * (p.y / 120.0);
  int idx = int(clamp(floor(f * 2.0 + th), 0.0, 1.0));
  if (p.y > 104.0 && p.y < 106.0) idx = 4;                                                   // eave beam
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float sw = sin(t * 1.4 + fi * 1.7) * 0.12;
    vec2 piv = vec2(20.0 + fi * 30.0, 104.0);
    vec2 q = p - piv; q = vec2(q.x * cos(sw) + q.y * sin(sw), -q.x * sin(sw) + q.y * cos(sw));
    if (abs(q.x) < 0.6 && q.y > -10.0 && q.y < 0.0) idx = 4;
    vec2 e = (q - vec2(0.0, -24.0)) / vec2(9.0, 12.0);
    float r = length(e);
    if (r < 1.0) { int body = (i == 2) ? 7 : 5; idx = (th > r * 1.1 - 0.15) ? 6 : body;
      if (abs(e.y) > 0.82) idx = 4; }
    float gd = length(q - vec2(0.0, -24.0));
    if (r >= 1.0 && gd < 20.0 && th < (1.0 - gd / 20.0) * 0.3) idx = 2;
  }
  float col = floor(p.x + p.y * 0.3);
  if (h11(col) > 0.72 && fract((p.y + t * 80.0 + h11(col + 9.0) * 300.0) / 46.0) < 0.12) idx = 9;
  if (p.y < 8.0) { idx = 0; float rr = length(vec2((p.x - 80.0) * 0.5, (p.y - 4.0) * 1.6));
    if (abs(rr - fract(t * 0.8) * 12.0) < 0.6) idx = 9; }
  return idx;
}
int testCard(vec2 p, float th){
  int bars[7] = int[7](7, 6, 8, 9, 5, 2, 3);
  int idx = bars[int(clamp(floor(p.x / (160.0 / 7.0)), 0.0, 6.0))];
  if (p.y < 26.0) idx = int(clamp(floor(p.x / 160.0 * 3.0 + th), 0.0, 3.0));
  float r = length(p - vec2(80.0, 66.0));
  if (abs(r - 30.0) < 1.0) idx = 7;
  return idx;
}
void main(){
  vec2 p = floor(gl_FragCoord.xy); ivec2 ip = ivec2(p); float th = bayer4(ip);
  int idx;
  if (uChan == 0) idx = riverScene(p, th, uTime);
  else if (uChan == 1) idx = rainScene(p, th, uTime);
  else idx = testCard(p, th);
  if (uOsd > 0.0) {                                       // "CH n" in the top right corner, 2x art pixels
    ivec2 q = ivec2((p - vec2(122.0, 104.0)) / 2.0);
    if (osdBit(0, q) || osdBit(1, q - ivec2(4, 0)) || osdBit(2 + uChan, q - ivec2(9, 0))) idx = 8;
  }
  gl_FragColor = vec4(uPal[idx], 1.0);
}`;

const FS_CRT = /* glsl */`
precision highp float;
uniform sampler2D uTex; uniform vec2 uBuf; uniform float uTime, uRows, uK, uGlitch, uRoll, uOn, uMotion;
varying vec2 vUv;
float h21(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
void main(){
  vec2 c = vUv * 2.0 - 1.0; float r2 = dot(c, c);
  vec2 uv = (c * (1.0 + uK * r2) / (1.0 + uK)) * 0.5 + 0.5;          // edge midpoints stay on the picture, corners round off
  if (any(lessThan(uv, vec2(0))) || any(greaterThan(uv, vec2(1)))) { gl_FragColor = vec4(vec3(0.004, 0.005, 0.007) * uOn, 1); return; }
  float tick = floor(uTime * 12.0);
  float row = floor(uv.y * 90.0);
  float g = step(mix(0.965, 0.5, uGlitch), h21(vec2(row, tick))) * uMotion;
  uv.x += g * (h21(vec2(row, 7.0 + tick)) - 0.5) * (0.03 + 0.18 * uGlitch);
  uv.y = fract(uv.y + uRoll);
  vec2 dir = normalize(c + 1e-5) * 0.0025 * r2;
  vec3 col = vec3(texture2D(uTex, uv - dir).r, texture2D(uTex, uv).g, texture2D(uTex, uv + dir).b);
  float sn = h21(gl_FragCoord.xy + tick * vec2(17.0, 31.0));
  col = mix(col, vec3(sn * 0.85), uGlitch * 0.75);
  float band = fract(uv.y - uTime * 0.11);                               // slow rolling noise band
  col *= 1.0 - 0.08 * uMotion * smoothstep(0.0, 0.05, band) * (1.0 - smoothstep(0.05, 0.12, band));
  if (uv.y < 0.025) col = mix(col, vec3(sn * 0.5), 0.5 * uMotion);
  // round 3: a lit CRT never shows true black (glass glow, raster bias) and a night picture needs its mids lifted, or the
  // pow 2.2 below crushes the navy to black and the set reads as a dark box from across the shop
  col = 0.14 + 0.86 * pow(max(col, vec3(0.0)), vec3(0.75));
  float s = sin(3.14159 * uv.y * uRows);
  col *= mix(0.64, 1.0, s * s);                                          // scanlines from content rows
  float triad = max(2.0, uBuf.x / 170.0);                                // ~3 buffer pixels per triad
  vec3 ph = vec3(0.0, 2.094, 4.189);
  col *= 0.78 + 0.22 * cos(6.2832 * gl_FragCoord.x / triad - ph);        // phosphor mask in buffer pixels
  col *= 1.0 - 0.18 * r2;                                                // round 3: softer vignette (was 0.35)
  col *= 1.3 * uOn;
  gl_FragColor = vec4(pow(max(col, vec3(0.0)), vec3(2.2)), 1.0);         // linear out (half-float target)
}`;

const VS_QUAD = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// ---------------------------------------------------------------- neon stroke font (unit em, y up, baseline 0)
function ell(cx, cy, rx, ry, a0, a1, n = 24) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); }
  return pts;
}
const GLYPHS = {
  C: { w: 0.7, s: [ell(0.36, 0.5, 0.34, 0.5, 45, 315)] },
  A: { w: 0.7, s: [[[0, 0], [0.35, 1], [0.7, 0]], [[0.14, 0.38], [0.56, 0.38]]] },
  P: { w: 0.6, s: [[[0, 0], [0, 1], [0.33, 1], ...ell(0.33, 0.75, 0.25, 0.25, 90, -90), [0, 0.5]]] },
  H: { w: 0.65, s: [[[0, 0], [0, 1]], [[0.65, 0], [0.65, 1]], [[0, 0.52], [0.65, 0.52]]] },
  E: { w: 0.55, s: [[[0.55, 1], [0, 1], [0, 0], [0.55, 0]], [[0, 0.52], [0.45, 0.52]]] },
  B: { w: 0.6, s: [[[0, 0], [0, 1], [0.32, 1], ...ell(0.32, 0.76, 0.24, 0.24, 90, -90), [0, 0.52]],
                   [[0.3, 0.52], ...ell(0.34, 0.26, 0.26, 0.26, 90, -90), [0, 0]]] },
  N: { w: 0.65, s: [[[0, 0], [0, 1], [0.65, 0], [0.65, 1]]] },
  T: { w: 0.6, s: [[[0, 1], [0.6, 1]], [[0.3, 1], [0.3, 0]]] },
  R: { w: 0.6, s: [[[0, 0], [0, 1], [0.33, 1], ...ell(0.33, 0.75, 0.25, 0.25, 90, -90), [0, 0.5]], [[0.28, 0.5], [0.6, 0]]] },
  G: { w: 0.72, s: [[...ell(0.36, 0.5, 0.34, 0.5, 45, 360), [0.4, 0.5]]] },
  ' ': { w: 0.4, s: [] },
};
const MARKS = {
  grave: cx => [[[cx - 0.1, 1.38], [cx + 0.06, 1.16]]],
  circ: cx => [[[cx - 0.16, 1.12], [cx, 1.3], [cx + 0.16, 1.12]]],
  circAcute: cx => [[[cx - 0.16, 1.12], [cx, 1.3], [cx + 0.16, 1.12]], [[cx + 0.2, 1.3], [cx + 0.32, 1.5]]],
  breve: cx => [ell(cx, 1.32, 0.16, 0.14, 200, 340, 12)],
};
// "CA PHE / BEN TRANG" (Moon Wharf Café), invented name
const LINES = [
  { text: [['C'], ['A', 'grave'], [' '], ['P'], ['H'], ['E', 'circ']], em: 70, base: 112, hue: 328, light: 68 },
  { text: [['B'], ['E', 'circAcute'], ['N'], [' '], ['T'], ['R'], ['A', 'breve'], ['N'], ['G']], em: 48, base: 214, hue: 186, light: 66 },
];
const FLICKER = { line: 1, index: 8 };     // the G of TRANG

function layoutSign() {
  const groups = new Map();                  // key "hue|flick" -> {hue, light, flick, paths:[Path2D], width}
  let flickBox = null;
  const add = (key, hue, light, flick, width, path) => {
    if (!groups.has(key)) groups.set(key, { hue, light, flick, width, paths: [] });
    groups.get(key).paths.push(path);
  };
  const toPath = (pts, ox, base, em) => {
    const p = new Path2D(); let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
    pts.forEach(([x, y], i) => { const X = ox + x * em, Y = base - y * em; if (i) p.lineTo(X, Y); else p.moveTo(X, Y);
      minx = Math.min(minx, X); maxx = Math.max(maxx, X); miny = Math.min(miny, Y); maxy = Math.max(maxy, Y); });
    return { p, box: [minx, miny, maxx, maxy] };
  };
  LINES.forEach((L, li) => {
    const sp = 0.2;
    let w = 0; L.text.forEach(([ch], i) => { w += GLYPHS[ch].w + (i ? sp : 0); });
    const moonW = li === 0 ? 1.0 : 0;
    let ox = (NEON_W - (w + moonW) * L.em) / 2 + moonW * L.em;
    const tube = Math.max(4, L.em * 0.08);
    if (li === 0) {                                          // crescent moon in amber at the left of line 1
      const cx = ox - 0.62 * L.em, cy = 0.55;
      const pts = [...ell(0, 0, 0.36, 0.36, 60, 300, 28), ...ell(0.16, 0.02, 0.27, 0.3, 245, 115, 20)];
      pts.push(pts[0]);
      add('moon', 40, 62, false, tube, toPath(pts.map(([x, y]) => [x, y + cy]), cx, L.base, L.em).p);
    }
    L.text.forEach(([ch, mark], i) => {
      const G = GLYPHS[ch], flick = li === FLICKER.line && i === FLICKER.index;
      const strokes = [...G.s, ...(mark ? MARKS[mark](G.w / 2) : [])];
      for (const s of strokes) {
        const { p, box } = toPath(s, ox, L.base, L.em);
        add(`${li}|${flick}`, L.hue, L.light, flick, tube, p);
        if (flick) flickBox = flickBox ? [Math.min(flickBox[0], box[0]), Math.min(flickBox[1], box[1]),
          Math.max(flickBox[2], box[2]), Math.max(flickBox[3], box[3])] : box;
      }
      ox += (G.w + sp) * L.em;
    });
  });
  return { groups: [...groups.values()], flickBox };
}

function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function bakeNeon(groups) {
  const probe = makeCanvas(2, 2).getContext('2d');
  probe.filter = 'blur(2px)';
  const hasFilter = probe.filter === 'blur(2px)';
  const layer = (scale, draw) => {
    const c = makeCanvas(Math.ceil(NEON_W * scale), Math.ceil(NEON_H * scale)), g = c.getContext('2d');
    g.scale(scale, scale); g.globalCompositeOperation = 'lighter'; draw(g); return { c, s: scale };
  };
  const strokeAll = (g, paths, width, color, blur) => {
    g.save(); g.lineCap = g.lineJoin = 'round'; g.lineWidth = width; g.strokeStyle = color;
    if (blur) { if (hasFilter) g.filter = `blur(${blur}px)`; else { g.shadowBlur = blur * 2; g.shadowColor = color; } }
    for (const p of paths) g.stroke(p);
    g.restore();
  };
  const set = flick => {
    const gs = groups.filter(G => G.flick === flick);
    return [
      layer(1 / 3, g => gs.forEach(G => strokeAll(g, G.paths, G.width * 7, `hsla(${G.hue},100%,55%,.22)`, G.width * 5))),
      layer(1 / 2, g => gs.forEach(G => strokeAll(g, G.paths, G.width * 2.5, `hsla(${G.hue},100%,60%,.55)`, G.width * 1.6))),
      layer(1, g => gs.forEach(G => {
        strokeAll(g, G.paths, G.width, `hsl(${G.hue},100%,${G.light}%)`, 0);
        g.save(); g.globalCompositeOperation = 'source-atop'; g.translate(-0.6, -1.2);
        strokeAll(g, G.paths, G.width * 0.28, 'rgba(255,255,255,.9)', 0); g.restore();
      })),
    ];
  };
  return { base: set(false), flick: set(true) };
}

// ---------------------------------------------------------------- module
export async function create(ctx) {
  const { THREE, renderer, scene } = ctx;
  const L = ctx.layout || {};
  const disposables = [];
  const keep = o => (disposables.push(o), o);

  // ---------- CRT: two render targets and two quad scenes
  const pixRT = keep(new THREE.WebGLRenderTarget(PIX_W, PIX_H, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    depthBuffer: false, generateMipmaps: false }));
  const crtRT = keep(new THREE.WebGLRenderTarget(CRT_W, CRT_H, { type: THREE.HalfFloatType, depthBuffer: false,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true }));
  crtRT.texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy?.() || 1);
  const pal = ['#080b16', '#13233d', '#24345a', '#3d4d7a', '#4f3320', '#c63a2e', '#ffb55a', '#ffe2b0', '#5fd38a', '#7fa6c8']
    .map(h => { const n = parseInt(h.slice(1), 16); return new THREE.Vector3((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255); });
  // palette values stay in display (sRGB) space inside the art buffer; the CRT pass converts to linear
  const pixMat = keep(new THREE.ShaderMaterial({ vertexShader: VS_QUAD, fragmentShader: FS_PIX,
    uniforms: { uTime: { value: 0 }, uChan: { value: 0 }, uOsd: { value: 0 }, uPal: { value: pal } }, depthTest: false, depthWrite: false }));
  const crtMat = keep(new THREE.ShaderMaterial({ vertexShader: VS_QUAD, fragmentShader: FS_CRT,
    uniforms: { uTex: { value: pixRT.texture }, uBuf: { value: new THREE.Vector2(CRT_W, CRT_H) }, uTime: { value: 0 },
      uRows: { value: PIX_H }, uK: { value: 0.1 }, uGlitch: { value: 0 }, uRoll: { value: 0 }, uOn: { value: 1 }, uMotion: { value: 1 } },
    depthTest: false, depthWrite: false }));
  try { ctx.registerResolution?.(crtMat.uniforms.uBuf, 'screens.crt (render target 512x384)', { target: crtRT }); } catch { /* optional */ }
  const quadGeo = keep(new THREE.PlaneGeometry(2, 2));
  const pixScene = new THREE.Scene(), crtScene = new THREE.Scene(), quadCam = new THREE.Camera();
  const pixQuad = new THREE.Mesh(quadGeo, pixMat); pixQuad.frustumCulled = false; pixScene.add(pixQuad);
  const crtQuad = new THREE.Mesh(quadGeo, crtMat); crtQuad.frustumCulled = false; crtScene.add(crtQuad);

  // ---------- TV body on the back shelf (faces +z, toward the street)
  const interior = L.interior || {};
  const tvBase = anchorPoint(THREE, interior.tvShelf, new THREE.Vector3(-0.8, 1.2, -8.6));
  const tvFace = anchorFacing(THREE, interior.tvShelf, new THREE.Vector3(0, 0, 1));
  const TW = 0.52, TH = 0.4, TD = 0.42, SW = 0.36, SH = 0.27;   // round 4: screen 0.32x0.24 -> 0.36x0.27 (+27 % area)
  const tv = new THREE.Group(); tv.name = 'crt-tv';
  tv.position.copy(tvBase); tv.position.y += TH / 2 + 0.005;
  tv.rotation.y = Math.atan2(tvFace.x, tvFace.z);
  // round 3: the set's own lacquered walnut-veneer cabinet and a warm brown bezel (timberDark + near-black trim read as a
  // black box at the dim back of the shop)
  const cabMat = keep(new THREE.MeshPhysicalMaterial({ color: 0x7a5236, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.3 }));
  const trimMat = keep(new THREE.MeshStandardMaterial({ color: 0x3a3029, roughness: 0.4, metalness: 0.1 }));
  const cabGeo = keep(new THREE.BoxGeometry(TW, TH, TD));
  const cab = new THREE.Mesh(cabGeo, cabMat); cab.castShadow = cab.receiveShadow = true; tv.add(cab);
  const sx = -0.04;                                             // screen left of centre, knobs on the right (bezel ends 0.017 short of them)
  const parts = [];
  const bez = new THREE.BoxGeometry(SW + 0.05, SH + 0.05, 0.02); bez.translate(sx, 0, TD / 2 + 0.01); parts.push(bez);
  for (const ky of [0.08, -0.02]) { const k = new THREE.CylinderGeometry(0.018, 0.018, 0.025, 12); k.rotateX(Math.PI / 2);
    k.translate(TW / 2 - 0.06, ky, TD / 2 + 0.012); parts.push(k); }
  const grille = new THREE.BoxGeometry(0.07, 0.09, 0.006); grille.translate(TW / 2 - 0.06, -0.11, TD / 2 + 0.003); parts.push(grille);
  for (const s of [-1, 1]) { const a = new THREE.CylinderGeometry(0.003, 0.004, 0.34, 6); a.translate(0, 0.17, 0);
    a.rotateZ(s * 0.42); a.translate(0.02, TH / 2, -0.05); parts.push(a); }
  const ball = new THREE.SphereGeometry(0.03, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2); ball.translate(0.02, TH / 2, -0.05); parts.push(ball);
  const trimGeo = keep(mergeGeometries(parts.map(g => g.index ? g.toNonIndexed() : g)));
  parts.forEach(g => g.dispose());
  const trim = new THREE.Mesh(trimGeo, trimMat); trim.castShadow = true; tv.add(trim);
  const scrGeo = keep(new THREE.PlaneGeometry(SW, SH, 12, 9));
  { const pa = scrGeo.attributes.position;
    for (let i = 0; i < pa.count; i++) { const u = pa.getX(i) / (SW / 2), v = pa.getY(i) / (SH / 2); pa.setZ(i, 0.018 * (1 - 0.5 * (u * u + v * v))); }
    scrGeo.computeVertexNormals(); }
  const scrMat = keep(new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.16, metalness: 0,
    emissive: 0xffffff, emissiveMap: crtRT.texture, emissiveIntensity: 2.9 }));    // round 2: ×1.5 (screen read near-black in the window view); round 3: 2.6; round 4: 2.9
  const screen = new THREE.Mesh(scrGeo, scrMat); screen.position.set(sx, 0, TD / 2 + 0.012); screen.name = 'crt-screen'; tv.add(screen);
  scene.add(tv);
  const tvObjs = [screen, cab, trim];
  const tvWorld = new THREE.Vector3(); screen.getWorldPosition(tvWorld);

  // ---------- café sign on the far bank (faces -z)
  const signPos = anchorPoint(THREE, L.farBank?.signPos, new THREE.Vector3(-28, 3.2, 33.6));
  const { groups, flickBox } = layoutSign();
  const baked = bakeNeon(groups);
  const neonCanvas = makeCanvas(NEON_W, NEON_H), ng = neonCanvas.getContext('2d');
  const neonTex = keep(new THREE.CanvasTexture(neonCanvas));
  neonTex.colorSpace = THREE.SRGBColorSpace; neonTex.anisotropy = crtRT.texture.anisotropy;
  const compose = (x, y, w, h, flickA) => {
    ng.save(); ng.beginPath(); ng.rect(x, y, w, h); ng.clip();
    ng.globalCompositeOperation = 'source-over'; ng.fillStyle = '#000'; ng.fillRect(x, y, w, h);
    ng.globalCompositeOperation = 'lighter';
    const blit = Ls => { for (const l of Ls) ng.drawImage(l.c, x * l.s, y * l.s, w * l.s, h * l.s, x, y, w, h); };
    blit(baked.base);
    if (flickA > 0) { ng.globalAlpha = flickA; blit(baked.flick); ng.globalAlpha = 1; }
    ng.restore();
  };
  compose(0, 0, NEON_W, NEON_H, 1);
  const M = 48;                                                  // glow margin around the flickering letter
  const dirty = [Math.max(0, Math.floor(flickBox[0] - M)), Math.max(0, Math.floor(flickBox[1] - M)), 0, 0];
  dirty[2] = Math.min(NEON_W, Math.ceil(flickBox[2] + M)) - dirty[0]; dirty[3] = Math.min(NEON_H, Math.ceil(flickBox[3] + M)) - dirty[1];
  const signMat = keep(new THREE.MeshBasicMaterial({ map: neonTex, transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false }));
  signMat.color.setRGB(2.6, 2.6, 2.6);
  const signGeo = keep(new THREE.PlaneGeometry(4, 2));
  const sign = new THREE.Mesh(signGeo, signMat); sign.name = 'cafe-sign';
  sign.position.copy(signPos); sign.rotation.y = Math.PI; sign.renderOrder = 2;
  const boardMat = ctx.materials?.get?.('farSilhouette') || keep(new THREE.MeshStandardMaterial({ color: 0x0d1220, roughness: 0.9 }));
  const boardGeo = keep(new THREE.BoxGeometry(4.2, 2.2, 0.08));
  const board = new THREE.Mesh(boardGeo, boardMat); board.position.copy(signPos); board.position.z += 0.06;
  scene.add(sign, board);

  // ---------- state (own seeded stream: the shared rng stays untouched for other modules)
  let rs = ((ctx.seed ?? 11) | 0) * 131 + 17;
  const rng = () => { let a = (rs++) | 0; a = a + 0x6D2B79F5 | 0; let q = Math.imul(a ^ a >>> 15, 1 | a);
    q = q + Math.imul(q ^ q >>> 7, 61 | q) ^ q; return ((q ^ q >>> 14) >>> 0) / 4294967296; };
  let simT = 0, artT = 7, artAcc = 1, crtAcc = 1, chan = 0, glitchT = -1, pendingChan = -1, osdT = 0;
  const uploads = []; let lastUpload = -1, flickA = 1, shownA = 1;
  let nextFlick = 2 + rng() * 6, burst = [];
  let dirtyCRT = true;
  const MIN_UP = 1 / NEON_MAX_UPS + 1e-4;

  function scheduleFlicker() {
    // a drop (letter dims for 90–160 ms) or a buzzing burst of 3–5 short drops
    const n = rng() < 0.6 ? 1 : 3 + Math.floor(rng() * 3);
    let tt = simT; burst = [];
    for (let i = 0; i < n; i++) { const off = 0.1 + rng() * 0.2, dur = 0.09 + rng() * 0.07;
      burst.push([tt, tt + dur, off]); tt += dur + 0.09 + rng() * 0.08; }
    nextFlick = tt + 2 + rng() * 8;
  }

  function renderCRT() {
    const prev = renderer.getRenderTarget(), prevAuto = renderer.autoClear, xr = renderer.xr?.enabled;
    if (renderer.xr) renderer.xr.enabled = false;
    renderer.autoClear = true;
    crtMat.uniforms.uBuf.value.set(CRT_W, CRT_H);           // render-target pixels, re-asserted before use
    renderer.setRenderTarget(pixRT); renderer.render(pixScene, quadCam);
    renderer.setRenderTarget(crtRT); renderer.render(crtScene, quadCam);
    renderer.setRenderTarget(prev); renderer.autoClear = prevAuto;
    if (renderer.xr) renderer.xr.enabled = xr;
  }

  return {
    update(dt, t) {
      const reduced = !!ctx.reduced;
      simT += dt;
      // ---- TV click → channel change with a short glitch
      if (ctx.pointer?.clicked) {
        const h = pick(ctx, tvObjs);
        if (h) {
          pendingChan = (chan + 1) % 3; glitchT = 0; osdT = 1.6;
          ctx.events?.emit?.('interact', { what: 'tv', point: h.point.clone() });
          if (reduced) { chan = pendingChan; pendingChan = -1; glitchT = -1; }
        }
      }
      let glitch = 0, roll = 0;
      if (glitchT >= 0) {
        glitchT += dt;
        if (pendingChan >= 0 && glitchT > 0.14) { chan = pendingChan; pendingChan = -1; }
        glitch = Math.max(0, 1 - glitchT / 0.42); roll = 0.35 * glitch * glitch * Math.sin(glitchT * 26);
        if (glitchT > 0.42) glitchT = -1;
      }
      osdT = Math.max(0, osdT - dt);
      // ---- art clock steps at 12 Hz (reduced motion: frozen on a good frame)
      if (!reduced) { artAcc += dt; if (artAcc >= 1 / 12) { artT += Math.floor(artAcc * 12) / 12; artAcc %= 1 / 12; dirtyCRT = true; } }
      const near = ctx.camera.position.distanceTo(tvWorld) < 6;
      crtAcc += dt;
      const crtRate = glitchT >= 0 ? 30 : near ? 24 : 10;
      if (crtAcc >= 1 / crtRate && (dirtyCRT || glitchT >= 0 || !reduced)) {
        crtAcc = 0; dirtyCRT = false;
        pixMat.uniforms.uTime.value = artT; pixMat.uniforms.uChan.value = chan; pixMat.uniforms.uOsd.value = osdT > 0 ? 1 : 0;
        crtMat.uniforms.uTime.value = reduced ? 3.3 : simT; crtMat.uniforms.uGlitch.value = glitch;
        crtMat.uniforms.uRoll.value = roll; crtMat.uniforms.uMotion.value = reduced ? 0 : 1;
        renderCRT();
      }
      // ---- neon flicker (reduced motion: steady sign)
      let want = 1;
      if (!reduced) {
        if (simT >= nextFlick && !burst.length) scheduleFlicker();
        for (const [a, b, off] of burst) if (simT >= a && simT < b) want = off;
        if (burst.length && simT > burst[burst.length - 1][1]) burst = [];
      }
      flickA = want;
      while (uploads.length && simT - uploads[0] > 1) uploads.shift();
      if (flickA !== shownA && simT - lastUpload >= MIN_UP && uploads.length < NEON_MAX_UPS) {
        compose(dirty[0], dirty[1], dirty[2], dirty[3], flickA);
        neonTex.needsUpdate = true; shownA = flickA; lastUpload = simT; uploads.push(simT);
      }
    },
    check() {
      while (uploads.length && simT - uploads[0] > 1) uploads.shift();
      return { neonUploadsPerSec: uploads.length, crtBufferPixels: CRT_W * CRT_H + PIX_W * PIX_H,
        tvChannel: chan, neonDirtyRect: dirty.slice(), tvAt: tvWorld.toArray().map(v => +v.toFixed(2)) };
    },
    onContextRestored() { neonTex.needsUpdate = true; dirtyCRT = true; crtAcc = 1; },
    dispose() {
      scene.remove(tv, sign, board);
      for (const d of disposables) d.dispose?.();
    },
    // for audio and tests
    tvPosition: tvWorld, signPosition: signPos,
  };
}
