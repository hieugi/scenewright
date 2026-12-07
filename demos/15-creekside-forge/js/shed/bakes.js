// Creekside Forge — baked surfaces of the shed and its props (owner B3). GLSL `surf(uv, s)` for pbr-bake.js.
// Tiling maps use uv in tile units (scaleUV / Builder UVs in metres ÷ tile); one-off maps (door face, bench top) map the
// whole face, with uv → metres through uniforms. Values: physical-values.js (oak, soilDry, rust, ironRaw) and
// families-hard.md §1, §4; weathering.md §3 (bands in metres), recipe drying-ring-stains.

let shared = null;
/** One PBRBaker per page, shared by shed.js and shedprops.js. */
export function getBaker(ctx) {
  if (shared && shared.ctx === ctx) return shared.baker;
  const { PBRBaker } = ctx.lib.pbrBake;
  shared = { ctx, baker: new PBRBaker(ctx.THREE, ctx.renderer, { quality: 'low', preview: 256, tile: 512 }) };
  return shared.baker;
}

// weathered softwood planks, grain along v; tile 1 m. Sheltered colour (brown); the shed shader greys the exposed parts.
export const SHED_WOOD = /* glsl */ `
void surf(vec2 uv, inout Surf s) {
  float w = fbm(uv, vec2(1.0, 1.0), 2, uSeed);                       // gentle, long wander of the grain only
  float x = uv.x * 110.0 + (w - 0.5) * 3.0 + (gnoise(uv * vec2(3.0, 1.0), vec2(3.0, 1.0), uSeed + 9.0) - 0.5) * 1.2;
  float ring = fract(x);
  float late = ss(0.6, 0.85, ring) * (1.0 - ss(0.93, 1.0, ring));
  float fine = fbm(uv, vec2(160.0, 4.0), 3, uSeed + 3.0);            // streaks: narrow across, long along the grain
  float blot = fbm(uv, vec2(3.0, 2.0), 3, uSeed + 5.0);
  float chk = scratches(uv, 9.0, 0.35, 1.5708, 0.03, 0.012, uSeed + 7.0);       // drying checks along the grain
  vec3 early = L(0.50, 0.38, 0.27), lateC = L(0.42, 0.31, 0.21);
  s.albedo = mix(early, lateC, late) * (0.85 + 0.3 * blot) * (0.9 + 0.2 * fine);
  s.albedo *= 1.0 - 0.6 * chk;
  s.rough = 0.78 + 0.12 * fine - 0.06 * late;
  s.metal = 0.0;
  s.height = 0.5 + 0.04 * late + 0.03 * fine - 0.35 * chk;   // earlywood eroded, latewood raised
  s.ao = 1.0 - 0.5 * chk;
}`;

// hardwood (oak / ash) for the bench frame, handles, rack, tray, stump, bucket staves; tint with material.color. Tile 0.5 m.
export const HARD_WOOD = /* glsl */ `
void surf(vec2 uv, inout Surf s) {
  float w = fbm(uv, vec2(1.0, 1.0), 2, uSeed);
  float x = uv.x * 90.0 + (w - 0.5) * 3.0 + (gnoise(uv * vec2(3.0, 1.0), vec2(3.0, 1.0), uSeed + 9.0) - 0.5) * 1.0;
  float ring = fract(x);
  float late = ss(0.6, 0.9, ring) * (1.0 - ss(0.94, 1.0, ring));
  float pores = ss(0.62, 0.8, gnoise(uv * vec2(220.0, 18.0), vec2(220.0, 18.0), uSeed + 4.0)) * (1.0 - late);
  float ray = ss(0.8, 0.95, gnoise(uv * vec2(30.0, 90.0), vec2(30.0, 90.0), uSeed + 6.0));
  float blot = fbm(uv, vec2(3.0, 2.0), 3, uSeed + 5.0);
  s.albedo = mix(L(0.66, 0.52, 0.38), L(0.55, 0.41, 0.28), late) * (0.88 + 0.24 * blot) * (0.92 + 0.16 * fbm(uv, vec2(120.0, 3.0), 2, uSeed + 12.0));
  s.albedo *= 1.0 - 0.25 * pores;
  s.albedo = mix(s.albedo, s.albedo * 1.1, ray * 0.5);
  s.rough = 0.62 + 0.1 * blot + 0.12 * pores;
  s.metal = 0.0;
  s.height = 0.5 + 0.04 * late - 0.08 * pores;
  s.ao = 1.0 - 0.3 * pores;
}`;

// packed earth floor with grit, small stones and forge scale; tile 1.5 m
export const EARTH = /* glsl */ `
void surf(vec2 uv, inout Surf s) {
  float lo = fbm(uv, vec2(3.0), 4, uSeed);
  float mid = fbm(uv, vec2(24.0), 4, uSeed + 2.0);
  vec3 v = voronoi(uv, vec2(70.0), 0.9, uSeed + 3.0);
  float stone = (1.0 - ss(0.18, 0.32, v.x)) * step(0.82, v.z);
  vec3 v2 = voronoi(uv, vec2(260.0), 0.9, uSeed + 4.0);
  float grit = (1.0 - ss(0.2, 0.45, v2.x)) * step(0.6, v2.z);
  float flake = (1.0 - ss(0.25, 0.4, voronoi(uv, vec2(140.0), 1.0, uSeed + 8.0).x)) * step(0.9, hash3(floor(uv * 140.0), uSeed + 9.0).x);
  vec3 soil = mix(L(0.36, 0.30, 0.24), L(0.29, 0.23, 0.17), lo) * (0.85 + 0.3 * mid);
  s.albedo = soil;
  s.albedo = mix(s.albedo, L(0.40, 0.38, 0.35) * (0.8 + 0.3 * v.z), stone);
  s.albedo = mix(s.albedo, L(0.44, 0.41, 0.36), grit * 0.25);
  s.albedo = mix(s.albedo, vec3(0.03), flake);                                  // black forge scale flakes
  s.rough = 0.9 - 0.25 * stone - 0.3 * flake;
  s.metal = 0.0;
  s.height = 0.5 + 0.06 * (mid - 0.5) + 0.25 * stone * (1.0 - v.x * 3.0) + 0.05 * grit;
  s.ao = 1.0 - 0.25 * (1.0 - mid) * (1.0 - stone);
}`;

// galvanised sheet: zinc spangle crystals, dulled, white-rust bloom in clusters; tile 0.5 m
export const GALV = /* glsl */ `
void surf(vec2 uv, inout Surf s) {
  vec3 sp = voronoi(uv, vec2(28.0), 1.0, uSeed);
  float cell = sp.z;
  float edge = ss(0.0, 0.06, sp.y - sp.x);
  float lo = fbm(uv, vec2(2.0), 4, uSeed + 1.0);
  float bloom = ss(0.55, 0.8, lo) * fbm(uv, vec2(20.0), 3, uSeed + 2.0);
  s.albedo = vec3(0.56, 0.57, 0.58) * (0.86 + 0.2 * cell) * (0.94 + 0.06 * edge);
  s.rough = 0.42 + 0.18 * cell + 0.15 * lo;
  s.metal = 1.0;
  float wr = ss(0.35, 0.7, bloom);                    // zinc oxide / carbonate: whitish, rough, dielectric
  s.albedo = mix(s.albedo, L(0.70, 0.70, 0.68), wr);
  s.rough = mix(s.rough, 0.85, wr);
  s.metal = mix(s.metal, 0.0, wr);
  s.height = 0.5 + 0.02 * edge + 0.05 * wr;
}`;

// hot-rolled / forged steel with mill scale and old pitting, for anvil body, tools, hinges, hoops; tile 0.25 m
export const STEEL = /* glsl */ `
void surf(vec2 uv, inout Surf s) {
  float lo = fbm(uv, vec2(3.0), 4, uSeed);
  float mid = fbm(uv, vec2(16.0), 4, uSeed + 2.0);
  vec3 pv = voronoi(uv, vec2(90.0), 0.9, uSeed + 3.0);
  float pit = (1.0 - ss(0.06, 0.2, pv.x)) * step(0.95, pv.z) * ss(0.4, 0.7, mid);   // sparse, in clusters
  // black forge scale (oxide, dielectric) over most of it; bare steel only in small worn patches, soft-edged
  float scaleMask = ss(0.1, 0.42, lo + 0.18 * (mid - 0.5));
  s.albedo = mix(vec3(0.30, 0.295, 0.29), vec3(0.045, 0.043, 0.042), scaleMask) * (0.9 + 0.2 * mid);
  s.rough = mix(0.45, 0.68, scaleMask) + 0.1 * (mid - 0.5);
  s.metal = 1.0 - scaleMask;
  s.albedo = mix(s.albedo, vec3(0.12), pit * 0.7);
  s.rough = mix(s.rough, 0.85, pit);
  s.height = 0.5 + 0.03 * (mid - 0.5) - 0.3 * pit;
  s.ao = 1.0 - 0.4 * pit;
}`;

// Door face, one-off map: uv ∈ [0,1)² → local metres (x: -0.425..0.425 across, +x = hinge edge facing the open front;
// y: 0..1.9 up). Layers in order (principle 2): weathered grey softwood (flat-sawn arches, eroded earlywood, checks) →
// primer → topcoat, lost by bands of a width in metres (weathering.md §3): e = (t − F) / |∇F|, F from joints, edges, nail
// heads, straps, flakes along the grain, rain exposure and the splash zone → chalking where rain hits (lower half, outer
// edge) → lifted paint rim with its shadow on the wood → mud splash at the foot → iron stain halos and rust runs below
// every nail head and strap (a stain on wood and paint: no rust layer on this non-ferrous material).
// Widths: primer border 0.8–4 mm, lifted rim 1.2 mm, rim shadow 1.5 mm (texel ≈ 0.83 × 1.86 mm at 1024²).
export const DOOR = /* glsl */ `
uniform vec2 uSize; uniform float uPlankW;
const float NY0 = 0.25, NY1 = 1.0, NY2 = 1.65;
// nail heads: two per plank on each ledge (y = 0.25, 1.0, 1.65); straps at y = 0.32 and 1.58 (with their own nails)
vec2 nailAt(int i, int j, int k) {
  float cx = -0.34 + float(i) * uPlankW + (k == 0 ? -0.045 : 0.045);
  return vec2(cx, j == 0 ? NY0 : (j == 1 ? NY1 : NY2));
}
float nailDist(vec2 p) {
  float d = 9.0;
  for (int i = 0; i < 5; i++) for (int j = 0; j < 3; j++) for (int k = 0; k < 2; k++) d = min(d, length(p - nailAt(i, j, k)));
  return d;
}
float strapDist(vec2 p) {          // strap hinges run from the hinge edge (+x) towards -x, tapering
  float d = 9.0;
  for (int j = 0; j < 2; j++) {
    float cy = j == 0 ? 0.32 : 1.58;
    float x0 = -0.25, x1 = 0.425;
    float hw = mix(0.012, 0.024, clamp((p.x - x0) / (x1 - x0), 0.0, 1.0));
    float dx = max(x0 - p.x, 0.0), dy = max(abs(p.y - cy) - hw, 0.0);
    d = min(d, length(vec2(dx, dy)));
  }
  return d;
}
// rain exposure: the lower half (splash and driven rain) and the outer (hinge) edge towards the open front
float rainHit(vec2 p) {
  float low = 1.0 - ss(0.45, 1.35, p.y);
  float edge = exp(-(uSize.x * 0.5 - p.x) / 0.12);
  return clamp(0.6 * low + 0.55 * edge * (0.45 + 0.55 * low), 0.0, 1.0);
}
float F(vec2 p) {                   // loss field: higher = paint goes first
  float pl = (p.x + uSize.x * 0.5) / uPlankW;
  float dEdge = min(fract(pl), 1.0 - fract(pl)) * uPlankW;                             // plank joints
  dEdge = min(dEdge, min(p.y, uSize.y - p.y));                                         // top / bottom edges
  dEdge = min(dEdge, uSize.x * 0.5 - abs(p.x));                                         // door sides
  vec2 q = p / uSize;
  float n = fbm(q, uSize * 6.0, 5, uSeed);
  float n2 = fbm(q, uSize * 24.0, 3, uSeed + 4.0);
  float rain = rainHit(p);
  float f = 0.55 * n + 0.15 * n2;
  f += 0.32 * exp(-dEdge / 0.03);                     // joints and edges hold water
  f += 0.30 * exp(-nailDist(p) / 0.018);              // around nail heads
  f += 0.18 * exp(-strapDist(p) / 0.02);              // along the straps
  f += 0.25 * (1.0 - ss(0.0, 0.45, p.y));             // splash zone at the foot
  f += 0.16 * rain;
  // whole flakes along the grain (paint cracks along the wood first): some cells of a stretched Voronoi go, mostly where
  // rain hits; F rises smoothly from the cell border so the front follows the crack with a finite gradient
  vec2 wq = q + (vec2(fbm(q, vec2(10.0, 8.0), 4, uSeed + 52.0), fbm(q, vec2(10.0, 8.0), 4, uSeed + 53.0)) - 0.5) * 0.06;
  vec3 vf = voronoi(wq, vec2(12.0, 11.0), 1.0, uSeed + 50.0);
  float lost = ss(0.88 - 0.32 * rain, 0.93 - 0.32 * rain, vf.z);
  float jag = (fbm(q, uSize * vec2(60.0, 30.0), 3, uSeed + 54.0) - 0.5) * 0.12;          // torn, not polygonal
  f += 0.32 * lost * ss(0.0, 0.10, vf.y - vf.x + jag);
  return f;
}
// rust runs below nail heads: narrow at the head, widening and fading downwards, wavering a little
float nailRuns(vec2 p) {
  float r = 0.0;
  for (int i = 0; i < 5; i++) for (int j = 0; j < 3; j++) for (int k = 0; k < 2; k++) {
    vec2 c = nailAt(i, j, k);
    float dy = c.y - p.y;
    if (dy < -0.006 || dy > 0.22 || abs(p.x - c.x) > 0.03) continue;
    vec3 hh = hash3(vec2(float(i * 7 + k), float(j)), uSeed + 60.0);
    float len = 0.05 + 0.15 * hh.x * hh.x + 0.05 * rainHit(c);
    float wob = (gnoise(vec2(dy * 30.0, hh.y * 17.0), vec2(64.0), uSeed + 61.0) - 0.5) * 0.006 * ss(0.0, 0.05, dy);
    float w = 0.0022 + 0.045 * max(dy, 0.0) * (0.6 + 0.8 * hh.z);
    float dx = abs(p.x - c.x - wob);
    float streak = 0.75 + 0.25 * gnoise(vec2(dx * 900.0, dy * 25.0), vec2(64.0), uSeed + 62.0);
    float a = (1.0 - ss(w * 0.45, w, dx)) * pow(1.0 - ss(0.0, len, dy), 1.5) * ss(-0.006, 0.0, dy);
    r = max(r, a * streak * (0.55 + 0.45 * hh.y));
  }
  return r;
}
void surf(vec2 uv, inout Surf s) {
  vec2 p = vec2(uv.x * uSize.x - uSize.x * 0.5, uv.y * uSize.y);
  vec2 q = p / uSize;
  float rain = rainHit(p);
  // ---- weathered softwood under everything: flat-sawn arches (rings around a pith behind the plank), eroded earlywood
  float pl = (p.x + uSize.x * 0.5) / uPlankW, plankId = floor(pl);
  vec3 ph = hash3(vec2(plankId, 3.0), uSeed + 70.0);
  float xc = (fract(pl) - 0.5) * uPlankW - (ph.x - 0.5) * 0.08;                       // across the plank from the pith line
  float depth = 0.06 + 0.06 * ph.y + 0.015 * sin(p.y * (1.3 + ph.z) + ph.x * 6.0) + 0.012 * p.y;   // pith depth, log taper
  float ringR = sqrt(xc * xc + depth * depth) * (230.0 + 60.0 * ph.z) + (fbm(q + plankId * 0.21, vec2(3.0, 4.0), 3, uSeed + 20.0) - 0.5) * 2.0;
  float rf = fract(ringR);
  float late = ss(0.55, 0.8, rf) * (1.0 - ss(0.9, 1.0, rf));                            // latewood: dense, stands up
  float fine = fbm(q, uSize * vec2(110.0, 6.0), 3, uSeed + 21.0);                      // fibre streaks along the grain
  float chk = scratches(q, 90.0, 0.30, 1.5708, 0.02, 0.025, uSeed + 22.0) * ss(0.35, 0.7, fbm(q, vec2(5.0, 3.0), 3, uSeed + 23.0));
  vec3 wood = mix(L(0.57, 0.55, 0.51), L(0.46, 0.44, 0.41), 1.0 - late) * (0.88 + 0.24 * fine);   // silver latewood, greyer grooves
  wood = mix(wood, wood * vec3(1.04, 0.99, 0.92), 0.3 * (1.0 - rain));                // sheltered: a little browner
  wood *= 1.0 - 0.55 * chk;
  float woodH = 0.30 + 0.08 * late + 0.02 * fine - 0.25 * chk;
  // ---- paint front (bands of a width in metres)
  float h = 0.0015;
  float f0 = F(p), fx = F(p + vec2(h, 0.0)), fy = F(p + vec2(0.0, h));
  float grad = max(length(vec2(fx - f0, fy - f0)) / h, 2.0);    // per metre
  float e = (0.72 - f0) / grad;                                 // signed distance to the topcoat front, metres (+ = paint)
  float bandV = fbm(q, uSize * 3.0, 3, uSeed + 11.0);
  float primerW = 0.0008 + 0.0032 * bandV * bandV;              // thin pale border, 0.8–4 mm, wider in places
  float curlW = 0.0012, shadowW = 0.0015;
  float onPaint = ss(-0.0004, 0.0004, e);
  float onPrimer = ss(-0.0004, 0.0004, e + primerW) * (1.0 - onPaint);
  float rim = onPaint * (1.0 - ss(0.0, curlW, e));               // lifted topcoat edge catches the light
  float ePr = -(e + primerW);                                    // distance outside the primer edge (on the wood)
  float shade = (1.0 - onPaint - onPrimer) * (1.0 - ss(0.0, shadowW, ePr)) + onPrimer * (1.0 - ss(0.0, shadowW, -e)) * 0.6;
  // ---- paint: old blue-grey, mottled, crazed ahead of the front, chalky and faded where rain hits
  float mott = fbm(q, uSize * 2.0, 4, uSeed + 30.0);
  vec3 paint = L(0.37, 0.45, 0.48) * (0.88 + 0.22 * mott);
  float chalkN = fbm(q, vec2(uSize.x * 14.0, uSize.y * 2.0), 4, uSeed + 32.0);         // streaky, along the run of water
  float chalk = clamp(rain * (0.55 + 0.6 * chalkN), 0.0, 1.0);
  vec3 lum = vec3(dot(paint, vec3(0.2126, 0.7152, 0.0722)));
  paint = mix(paint, mix(lum, paint, 0.45) * 1.35 + 0.015, chalk * 0.85);               // pigment binder gone: paler, greyer
  vec3 vc = voronoi(q, uSize * 70.0, 1.0, uSeed + 31.0);
  float craze = (1.0 - ss(0.0, 0.06, vc.y - vc.x)) * (1.0 - ss(0.0, 0.03, e)) * (0.5 + 0.5 * chalk);
  vec3 primer = L(0.70, 0.68, 0.62) * (0.92 + 0.12 * mott);
  s.albedo = wood;
  s.albedo = mix(s.albedo, primer, onPrimer);
  s.albedo = mix(s.albedo, paint * (1.0 + 0.18 * rim), onPaint);
  s.albedo *= 1.0 - 0.35 * craze * onPaint;
  s.albedo *= 1.0 - 0.45 * shade;
  float paintRough = mix(mix(0.66, 0.58, mott), 0.92, chalk);
  s.rough = mix(0.88, paintRough, onPaint + onPrimer * 0.7);
  s.metal = 0.0;
  // paint fills most of the wood relief: only a faint raised grain shows through the coats
  float coat = clamp(onPaint + onPrimer, 0.0, 1.0);
  s.height = mix(woodH, 0.33 + 0.02 * late + 0.01 * fine, coat) + 0.04 * onPrimer + 0.10 * onPaint + 0.07 * rim - 0.03 * craze * onPaint;
  s.ao = 1.0 - 0.5 * shade;
  // ---- foot: wet end grain darkens the bottom edge; mud splash drops and a film, both over paint and wood
  float wetFoot = (1.0 - ss(0.0, 0.06 + 0.04 * fine, p.y));
  s.albedo *= 1.0 - 0.35 * wetFoot;
  vec3 vd = voronoi(q, vec2(uSize.x * 180.0, uSize.y * 180.0), 1.0, uSeed + 80.0);
  float dropR = 0.12 + 0.3 * vd.z;
  float splashH = exp(-p.y / 0.11);
  float drops = (1.0 - ss(dropR * 0.7, dropR, vd.x)) * step(1.0 - 0.75 * splashH, fract(vd.z * 13.7));
  float film = splashH * (0.35 + 0.65 * fbm(q, uSize * vec2(10.0, 30.0), 3, uSeed + 81.0)) * ss(0.0, 0.04, p.y + 0.01);
  float mud = clamp(max(film * 0.75, drops * (0.4 + 0.6 * splashH)), 0.0, 1.0);
  s.albedo = mix(s.albedo, L(0.33, 0.27, 0.21) * (0.85 + 0.3 * vd.z), mud * 0.85);
  s.rough = mix(s.rough, 0.93, mud);
  s.height += 0.03 * drops * splashH;
  // ---- plank joints: dark grooves
  float joint = 1.0 - ss(0.0015, 0.004, min(fract(pl), 1.0 - fract(pl)) * uPlankW);
  s.albedo *= 1.0 - 0.75 * joint; s.height -= 0.3 * joint; s.ao *= 1.0 - 0.7 * joint;
  // ---- iron: halos round nail heads, runs below nails and below the straps (water carries oxide down)
  float below = 9.0;
  for (int j = 0; j < 2; j++) {
    float cy = j == 0 ? 0.32 : 1.58;
    float dy = cy - p.y;
    float sx = fbm(vec2(q.x, 0.0), vec2(uSize.x * 30.0, 1.0), 2, uSeed + 40.0 + float(j));
    if (dy > 0.0 && p.x > -0.25) below = min(below, dy * 0.18 / (0.3 + sx));
  }
  float runs = (1.0 - ss(0.0, 0.05, below)) * ss(0.45, 0.75, fbm(q, vec2(uSize.x * 60.0, uSize.y * 2.0), 3, uSeed + 41.0));
  float halo = exp(-max(nailDist(p) - 0.006, 0.0) / 0.005);
  float stain = clamp(halo * 0.85 + runs * 0.55 + nailRuns(p) * 0.8, 0.0, 1.0);
  s.albedo *= mix(vec3(1.0), vec3(0.62, 0.40, 0.24), stain);                          // rust-orange on pale paint
  s.albedo = mix(s.albedo, L(0.42, 0.24, 0.12), stain * 0.25);
}`;

// Bench top, one-off map: uv → metres (x along the length 0..len, y across 0..depth). Thick oiled planks, cup rings
// (recipe drying-ring-stains: pinned dark rim, paler centre, receding rings), knife marks in many directions, a scorch.
export const BENCH_TOP = (cups) => /* glsl */ `
uniform vec2 uSize; uniform float uPlankW;
const int NCUPS = ${cups.length};
const vec4 CUPS[${cups.length}] = vec4[](${cups.map((c) => `vec4(${c.map((v) => v.toFixed(4)).join(', ')})`).join(', ')});   // x, y (m), radius (m), key
float sq(float x) { return x * x; }
float ringStain(vec2 q, float key, float aa, out float inner) {
  float r = length(q), a = atan(q.y, q.x);
  inner = 0.0;
  if (r > 1.25) return 0.0;
  float lo = gnoise(q * 4.0 + key * 7.0, vec2(64.0), key);
  lo = 0.6 * lo + 0.4 * gnoise(q * 9.0 + key * 3.0, vec2(64.0), key + 1.0);
  float d = r - 1.0 + 0.12 * (lo - 0.5) + 0.02 * cos(3.0 * a + key);
  float settled = 0.5 + 0.5 * cos(a - 2.2 + key);
  float w = 0.02 + 0.06 * settled;
  float fw = w + 0.4 * aa;
  float dep = exp(-sq(d / fw)) * (0.4 + 0.5 * settled) * w / fw;
  for (int k = 1; k <= 3; k++) {
    float dk = d + float(k) * (0.046 + 0.012 * sin(2.0 * a + key));
    float wk = 0.012 + 0.4 * aa;
    dep += 0.35 * exp(-sq(dk / wk)) * (0.012 / wk) * ss(0.35 + 0.03 * float(k), 0.64, lo);
  }
  inner = 1.0 - ss(-0.04, 0.0, d);
  return clamp(dep + 0.05 * inner, 0.0, 1.0);
}
void surf(vec2 uv, inout Surf s) {
  vec2 p = uv * uSize;
  vec2 q = uv;
  float pl = p.y / uPlankW, plankId = floor(pl);
  // oak grain along x, each plank its own pattern
  float w = fbm(q + vec2(0.0, plankId * 0.31), vec2(3.0, 2.0), 2, uSeed + plankId);
  float gx = p.y * 140.0 + (w - 0.5) * 3.0 + sin(p.x * 2.0 + plankId * 1.7) * 0.6;
  float late = ss(0.6, 0.9, fract(gx)) * (1.0 - ss(0.94, 1.0, fract(gx)));
  float pores = ss(0.62, 0.8, gnoise(vec2(p.x * 18.0, p.y * 260.0), vec2(floor(uSize.x * 18.0), floor(uSize.y * 260.0)), uSeed + 4.0)) * (1.0 - late);
  float blot = fbm(q, vec2(4.0, 2.0), 3, uSeed + 5.0);
  vec3 oak = mix(L(0.50, 0.36, 0.22), L(0.42, 0.29, 0.17), late) * (0.85 + 0.3 * blot) * (0.92 + 0.16 * fbm(q, vec2(6.0, 200.0), 2, uSeed + 12.0));   // oiled: darker, warmer
  oak *= 1.0 - 0.3 * pores;
  float rough = 0.42 + 0.12 * blot + 0.15 * pores;
  float h = 0.5 + 0.03 * late - 0.06 * pores;
  // wear: the front edge (y ~ depth) and the middle are worked; oil worn there, a little paler and rougher
  float work = exp(-sq((p.x - uSize.x * 0.55) / 0.45)) * 0.6 + (1.0 - ss(0.0, 0.12, p.y)) * 0.5;   // front edge at y = 0
  oak = mix(oak, oak * 1.12, work * 0.5); rough += 0.12 * work;
  // knife marks: thousands of short thin cuts in many directions, denser where work happens (families-hard.md §4)
  float px = 1.0 / 1024.0;
  float cuts = 0.0;
  for (int k = 0; k < 3; k++) {
    float per = k == 0 ? 90.0 : (k == 1 ? 160.0 : 260.0);
    cuts = max(cuts, scratches(q, per, 0.45 + 0.2 * work, float(k) * 1.1, 3.1, 0.035, uSeed + 50.0 + float(k)) * (0.35 + 0.65 * float(k == 0 ? 1 : 0)));
  }
  cuts *= ss(0.25, 0.7, work + 0.25 * fbm(q, vec2(6.0, 3.0), 3, uSeed + 60.0));
  oak *= 1.0 - 0.5 * cuts; h -= 0.1 * cuts; rough += 0.12 * cuts;
  // scorch where a hot piece was set down
  float sc = exp(-sq(length((p - vec2(1.30, 0.17)) / vec2(0.07, 0.045)))) * (0.7 + 0.3 * fbm(q, vec2(40.0, 20.0), 3, uSeed + 70.0));
  oak = mix(oak, L(0.06, 0.04, 0.03), ss(0.2, 0.8, sc)); rough = mix(rough, 0.8, ss(0.3, 0.9, sc)); h -= 0.04 * sc;
  // cup rings: tannin / tea marks on oiled oak: darker pinned rim, paler (bleached) centre veil, nested receding rings
  for (int i = 0; i < NCUPS; i++) {
    vec4 c = CUPS[i];
    float inner;
    float dep = ringStain((p - c.xy) / c.z, c.w, (uSize.x / 1024.0) / c.z, inner);
    oak = mix(oak, oak * vec3(0.42, 0.35, 0.29), dep);          // dark rim (absorption, not grey)
    oak = mix(oak, oak * 1.18 + vec3(0.02), inner * 0.5 * (1.0 - dep));   // paler centre
    rough = mix(rough, 0.68, max(dep, inner * 0.5));             // ring shows as a dull mark in the reflection
  }
  // plank joints
  float joint = 1.0 - ss(0.001, 0.0035, min(fract(pl), 1.0 - fract(pl)) * uPlankW);
  oak *= 1.0 - 0.8 * joint; h -= 0.35 * joint;
  s.albedo = oak; s.rough = clamp(rough, 0.3, 0.9); s.metal = 0.0; s.height = h; s.ao = 1.0 - 0.6 * joint - 0.2 * cuts;
}`;
