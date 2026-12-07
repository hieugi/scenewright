// Creekside Forge: GLSL of the raymarched mossy granite boulder (B1 World). Rules: scenewright-procedural
// raymarch-sdf.md §10–13 (rules adapted from glsl-studies, MIT): tetrahedral normals with unit-sign weights, e from the
// object size and the ray length; hit when d < ε·t; clamped step with minStep = 0.4·ε (< 0.5·ε); step factor 0.45 on the
// displaced field; 5 bisection steps on overshoot; soft shadow k·h/t over the boulder SDF only, from p + N·bias with
// tMin = 2·bias; no pow of a possibly negative base; NaN tests that survive the optimiser (`!(abs(x) < 1e30)`).
// Pass 1 (half resolution, RawShaderMaterial, MRT): o0 = (world normal, t − tEntry), o1 = (AO, sun visibility, hit,
// steps used). With DIAG defined it writes the five counter bits (1 nonFiniteDist, 2 exhaustedNear, 4 exhaustedHole,
// 8 overshoot, 16 nonFiniteShade) into one RGBA8 channel instead. Pass 2 (full resolution) lives in boulder.js.

/** Distance field. Uniforms (or globals in the checks): uC centre, uRot world→local, uR radius, uDisp detail amplitude
 * (m, the knob), uLump lump amplitude (× r), uFacet facet strength 0..1. Local frame: y up, scaled by the radii below. */
export const SDF_GLSL = /* glsl */ `
bool bad(float x) { return !(abs(x) < 1e30); }
float h31(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise3(vec3 x) {
  vec3 i = floor(x), f = x - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float smaxk(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return max(a, b) + h * h * k * 0.25; }
vec3 bRadii() { return uR * vec3(1.22, 0.86, 1.0); }
// approximate ellipsoid distance (Inigo Quilez's k0·(k0−1)/k1 bound), guarded at the centre
float sdEll(vec3 p, vec3 r) { float k0 = length(p / r), k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / max(k1, 1e-6); }
vec3 toLocal(vec3 p) { return uRot * (p - uC); }
// base: ellipsoid cut by four joint (fracture) planes, smoothly blended with a small radius so the faces read as split
// planes with worn edges, not a round blob. bFlat (0..1) = how much a plane face dominates: the lumps fade there (a
// split face is flatter than the exfoliated dome). Smooth max of convex fields stays convex (the far bound holds).
float bFlat = 0.0;
float cutF(float d, vec3 q, vec3 n, float o, float k) {
  float pl = dot(q, normalize(n)) - o * uR;
  bFlat = max(bFlat, smoothstep(-0.06 * uR, 0.02 * uR, pl - d));
  return mix(d, smaxk(d, pl, k * uR), uFacet);
}
float baseD(vec3 q) {
  float d = sdEll(q, bRadii());
  bFlat = 0.0;
  d = cutF(d, q, vec3(0.18, 1.0, 0.12), 0.74, 0.16);
  d = cutF(d, q, vec3(-1.0, 0.15, 0.55), 1.0, 0.14);
  d = cutF(d, q, vec3(0.55, 0.2, 0.8), 0.95, 0.12);
  d = cutF(d, q, vec3(0.6, 0.35, -0.75), 0.93, 0.12);
  bFlat *= uFacet;
  return d;
}
float lumps(vec3 q) {
  vec3 s = q / uR;
  float a = uLump * uR * (1.0 - 0.6 * bFlat);
  return a * ((vnoise3(s * 1.3 + 3.1) - 0.5) * 1.4 + (vnoise3(s * 2.9 - 1.7) - 0.5) * 0.6 + (vnoise3(s * 6.5 + 5.0) - 0.5) * 0.35);
}
// granite surface detail: grain bumps plus scattered weathered-out pits (feldspar grains that fell out); amplitude =
// uDisp (the knob). The fine pits (< 5 cm) are in the shading normal of the composite, not in the field: they cannot be
// resolved by a half-resolution march and they set the field's slope (raymarch-sdf.md §11: shorten the step only where
// needed; here the cheaper move was to take the feature out of the field).
float detail(vec3 q) {
  float grain = (vnoise3(q * 9.0) - 0.5) * 1.2;
  float pit = smoothstep(0.6, 0.9, vnoise3(q * 4.6 + 7.0));
  return uDisp * (grain - pit);
}
float dispBound() { return uLump * uR * 1.175 + uDisp * 1.6 + 1e-3; }   // |lumps| ≤ 1.175·uLump·r, |detail| ≤ 1.6·uDisp
// distance-only field for the march, normals and AO (raymarch-sdf.md §13: attributes only at the hit)
float mapD(vec3 p) {
  vec3 q = toLocal(p);
  float d = baseD(q), b = dispBound();
  // far from the shell: conservative bound, no noise. The smooth max of the facets bulges by up to k/4 = 0.075 r and the
  // ellipsoid estimate is not exact either, so 0.1 r is taken off as well; the threshold keeps the result ≥ 0.08 m.
  if (d > b + 0.08 + 0.1 * uR) return d - b - 0.1 * uR;
  return d + lumps(q) + detail(q);
}
// shadow field: no fine detail (the soft shadow cannot resolve it; cheaper)
float mapS(vec3 p) { vec3 q = toLocal(p); float d = baseD(q); return d + lumps(q); }
// tetrahedral normal, unit-sign weights (technique by Inigo Quilez, "Normals for an SDF")
vec3 calcNormal(vec3 p, float e) {
  const vec2 k = vec2(1.0, -1.0);
  return normalize(k.xyy * mapD(p + k.xyy * e) + k.yyx * mapD(p + k.yyx * e) +
                   k.yxy * mapD(p + k.yxy * e) + k.xxx * mapD(p + k.xxx * e));
}
vec2 boxHit(vec3 ro, vec3 rd, vec3 bmin, vec3 bmax) {
  vec3 inv = 1.0 / rd;                            // rd components are never exactly 0 after normalisation of a varying
  vec3 t0 = (bmin - ro) * inv, t1 = (bmax - ro) * inv;
  vec3 tn = min(t0, t1), tf = max(t0, t1);
  return vec2(max(max(tn.x, tn.y), tn.z), min(min(tf.x, tf.y), tf.z));
}
`;

export const MARCH_VERT = /* glsl */ `
precision highp float;
in vec3 position;
uniform mat4 modelMatrix; uniform mat4 viewMatrix; uniform mat4 projectionMatrix;
out vec3 vW;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
`;

const MARCH_UNIFORMS = /* glsl */ `
uniform vec3 uC; uniform mat3 uRot; uniform float uR; uniform float uDisp; uniform float uLump; uniform float uFacet;
uniform vec3 uCam; uniform vec3 uBMin; uniform vec3 uBMax; uniform float uNear; uniform vec3 uSun; uniform vec4 uGround;
uniform float uStepK; uniform float uForceNaN; uniform float uWaterY;
`;

export const MARCH_BODY = /* glsl */ `
#define STEPS 320
#define EPS_REL 0.0014
#define EPS_MIN 0.0006
float groundY(vec3 p) { return uGround.x * p.x + uGround.y * p.z + uGround.z; }
float softShadow(vec3 p, vec3 n, vec3 L) {
  float bias = 0.015 * uR, t = 2.0 * bias, res = 1.0;
  vec3 o = p + n * bias;
  for (int i = 0; i < 28; i++) {
    float h = mapS(o + L * t);
    res = min(res, 8.0 * h / t);
    t += clamp(h, 0.02, 0.25);
    if (res < 0.002 || t > 3.0 * uR) break;
  }
  res = clamp(res, 0.0, 1.0);
  return res * res * (3.0 - 2.0 * res);
}
float calcAO(vec3 p, vec3 n) {
  float occ = 0.0, sc = 1.0;
  for (int i = 1; i <= 5; i++) {
    float h = 0.012 + 0.11 * float(i) / 5.0 * uR;
    occ += (h - mapD(p + n * h)) * sc;
    sc *= 0.72;
  }
  return clamp(1.0 - 2.2 * occ / uR, 0.0, 1.0);
}
void marchPixel(out vec4 g0, out vec4 g1, out int flags) {
  flags = 0; g0 = vec4(0.0); g1 = vec4(0.0);
  vec3 ro = uCam, rd = normalize(vW - uCam);
  vec2 tb = boxHit(ro, rd, uBMin, uBMax);
  float t0 = max(tb.x, uNear), t1 = tb.y;
  // round 4: the stored distance is measured from THIS entry (box entry clamped by the near plane), the same origin the
  // composite rebuilds from. Round 1-3 stored t minus the inflated-ellipsoid entry below, so the rebuilt hit point sat
  // (ellipsoid entry - box entry) in front of the surface, a view-dependent offset: the granite swam when the camera turned.
  float tBox = t0;
  // tighter interval: the surface lies inside the ellipsoid inflated by the displacement bound (+30 % for the
  // ellipsoid estimate); grazing rays stop marching as soon as they leave it (raymarch-sdf.md §12: bound the interval)
  vec3 eR = bRadii() + 1.3 * dispBound() + 0.02;
  vec3 eo = toLocal(ro) / eR, ed = (uRot * rd) / eR;
  float ea = dot(ed, ed), eb = dot(eo, ed), ec = dot(eo, eo) - 1.0, eh = eb * eb - ea * ec;
  if (eh <= 0.0) return;
  eh = sqrt(eh);
  t0 = max(t0, (-eb - eh) / ea); t1 = min(t1, (-eb + eh) / ea);
  if (t1 <= t0) return;
  float t = t0, tPrev = t0, d = 1e9, eps = EPS_MIN;
  bool hit = false, exhausted = true;
  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * t;
    d = mapD(p);
    if (uForceNaN > 0.5 && i == 7) d = sqrt(-uForceNaN);      // counter self-test (?b1march=nan): sqrt of a negative = NaN
    if (bad(d)) { flags |= 1; exhausted = false; break; }
    eps = max(EPS_REL * t, EPS_MIN);
    if (d < -eps && i > 0) {
      flags |= 8;                                     // stepped inside: bisect between the last outside point and here
      float lo = tPrev, hi = t;
      for (int k = 0; k < 5; k++) { float m = 0.5 * (lo + hi); if (mapD(ro + rd * m) > 0.0) lo = m; else hi = m; }
      t = 0.5 * (lo + hi); hit = true; exhausted = false; break;
    }
    if (d < eps) { hit = true; exhausted = false; break; }
    tPrev = t;
    // step factor: 0.8 on the far-field bound (smooth base shape); inside the displaced shell 1 / (slope bound), the
    // slope bound = base + lumps (1.35) + detail (17 per metre of amplitude), measured: overshoot first appears at
    // 1.25× (knob 0) to 1.3× (knob max) of this step; uStepK (0.75) keeps a margin below that (raymarch-sdf.md §10–11).
    bool far = baseD(toLocal(p)) > dispBound() + 0.08 + 0.1 * uR;     // the same test as mapD's far branch
    float kk = far ? 0.8 : uStepK / (1.35 + 8.0 * uDisp);
    t += max(d * kk, 0.4 * eps);                      // minStep = 0.4 ε < 0.5 ε
    if (t > t1) { exhausted = false; break; }
    vec3 pn = ro + rd * t;
    if (pn.y < min(groundY(pn), uWaterY) - 0.3) { exhausted = false; break; }   // under the bank / bed: hidden, a miss
    g1.w = float(i + 1) / float(STEPS);
  }
  if (exhausted) { flags |= (d < 10.0 * eps) ? 2 : 4; return; }
  if (!hit) return;
  vec3 p = ro + rd * t;
  vec3 n = calcNormal(p, max(0.0012 * uR, 0.0006 * t));
  float ao = calcAO(p, n);
  float sun = dot(n, uSun) > 0.0 ? softShadow(p, n, uSun) : 0.0;
  float contact = mix(0.45, 1.0, smoothstep(0.0, 0.45, p.y - groundY(p)));
  g0 = vec4(n, t - tBox);
  g1 = vec4(ao * contact, sun, 1.0, g1.w);
  if (bad(n.x) || bad(n.y) || bad(n.z) || bad(g1.x) || bad(g1.y) || bad(g0.w)) flags |= 16;
}
`;

/** Pass-1 fragment shader (GLSL ES 3.00 body; three.js adds #version for RawShaderMaterial with glslVersion GLSL3). */
export function marchFrag({ diag = false } = {}) {
  return `precision highp float;
precision highp int;
in vec3 vW;
${MARCH_UNIFORMS}
${SDF_GLSL}
${MARCH_BODY}
${diag ? 'layout(location = 0) out vec4 oDiag;' : 'layout(location = 0) out vec4 o0;\nlayout(location = 1) out vec4 o1;'}
void main() {
  vec4 g0, g1; int flags;
  marchPixel(g0, g1, flags);
  ${diag ? 'oDiag = vec4(float(flags) / 255.0, g1.w, 0.0, 1.0);   // G: steps used / STEPS (read by tools only)' : 'o0 = g0; o1 = g1;'}
}
`;
}

/**
 * Known-answer check for glsl-check.mjs (one test group per channel, white = pass; CHECK_BREAK negative controls):
 * R: with lumps, detail and facets off the tetrahedral normal of the ellipsoid equals the analytic gradient
 *    normalize(q / r²) at surface points (dot > 0.9995);
 * G: with full displacement (knob max) the normal is finite and unit length at points on a shell around the surface;
 * B: the normal stays finite with a tiny e (1e-5 · r): the unit-sign weights do not underflow to a zero vector;
 * A: the field is finite at the centre (k1 guard) and the far-field bound never exceeds the true field.
 */
export function normalCheckFrag() {
  return `
vec3 uC = vec3(0.0); mat3 uRot = mat3(1.0); float uR = 1.1; float uDisp = 0.0; float uLump = 0.0; float uFacet = 0.0;
${SDF_GLSL}
float brk(int c) { return CHECK_BREAK == c ? 1.0 : 0.0; }
out vec4 fragColor;
void main() {
  vec2 u = gl_FragCoord.xy / vec2(64.0, 32.0);
  float th = 6.2831853 * u.x, ph = 3.1415926 * (0.04 + 0.92 * u.y);
  vec3 dir = vec3(sin(ph) * cos(th), cos(ph), sin(ph) * sin(th));
  vec3 r = bRadii();
  // R: analytic ellipsoid normal (point on the surface: q = r * dir)
  uDisp = 0.0; uLump = 0.0; uFacet = 0.0;
  vec3 q = r * dir;
  vec3 want = normalize(q / (r * r));
  vec3 n = calcNormal(q, 0.0012 * uR);
  bool R = dot(n, want * (1.0 - 2.0 * brk(0))) > 0.9995;
  // G: full knob, lumps and facets on, points on a shell around the base surface
  uDisp = 0.05; uLump = 0.075; uFacet = 1.0;
  vec3 qs = r * dir * (1.0 + 0.04 * (u.x - 0.5));
  vec3 ng = calcNormal(qs, 0.0012 * uR) * (1.0 + 0.5 * brk(1));
  bool G = !bad(ng.x) && !bad(ng.y) && !bad(ng.z) && abs(length(ng) - 1.0) < 1e-3;
  // B: tiny e still gives a finite unit normal
  vec3 nb = calcNormal(qs, 1e-5 * uR) * (1.0 + 0.5 * brk(2));
  bool B = !bad(nb.x) && abs(length(nb) - 1.0) < 1e-3;
  // A: finite at the centre; bound <= field far from the shell
  vec3 far = dir * uR * (1.6 + u.x);
  float bound = mapD(far), truth = baseD(far) + lumps(far) + detail(far);
  bool A = !bad(mapD(vec3(0.0))) && bound <= truth + 1e-5 - brk(3) * 1.0;
  fragColor = vec4(R, G, B, A);
}
`;
}
