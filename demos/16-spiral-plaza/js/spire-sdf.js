// Spiral Plaza: the spire's distance field, shared by the page (spire.js) and a GPU property check built from this
// file (signs, exact projection, bound of the corrected twist and of the whole field, after scenewright-procedural
// templates/sdf-props.glsl). No imports, so Node can read it too.
// Every distance function is labelled exact / bound / approx (scenewright-procedural raymarch-sdf.md §11).
// Local space: y = 0 at the top of the plinth, spire axis along +y.

export const SPIRE = {
  K: 2 * Math.PI * 1.25 / 16,  // twist rate, radians per metre (1.25 turns over the 16 m shaft)
  HS: 0.95,                     // half size of the rounded-square section
  RR: 0.18,                     // corner radius of the section
  SHAFT_H: 16.2,                // shaft height above the plinth
  CONE_R0: 4.2, CONE_H: 17.0,   // shaving cone: radius at y = 0, apex height
  RB: 1.45,                     // bounding cylinder radius = largest radius any evaluated point can have
  TOP: 18.45,                   // bounding cylinder height (the finial ends at 18.3)
  B0: 1.6, BS: 1.6, NB: 9, BAND_HH: 0.2, BAND_OUT: 0.11, BAND_RND: 0.05,
  BASE_R: 1.42, BASE_H: 0.55,   // stone base course (plain drum) under the shaft
  COLLAR_R: 1.30, COLLAR_H: 0.75, // brass collar sits on the base course, from BASE_H to COLLAR_H
  BEAD_Y: 15.8, BEAD_R: 0.3,
  FIN_Y0: 15.9, FIN_Y1: 18.3, FIN_R: 0.13, FIN_BALL_Y: 16.95, FIN_BALL_R: 0.19,
};
// Largest stretch of the twist at radius r: the Jacobian is a rotation times a shear with |shear| = k r, whose largest
// singular value is (kr + sqrt(k²r² + 4)) / 2 (not sqrt(1 + k²r²), which is smaller).
export const twistLipschitz = (k, r) => 0.5 * (k * r + Math.sqrt(k * k * r * r + 4));
SPIRE.L = twistLipschitz(SPIRE.K, SPIRE.RB);
SPIRE.CIRC_R = (SPIRE.HS - SPIRE.RR) * Math.SQRT2 + SPIRE.RR;
SPIRE.CONE_COS = SPIRE.CONE_H / Math.hypot(SPIRE.CONE_H, SPIRE.CONE_R0);

const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(+x.toPrecision(9)));
export const SPIRE_CONST_GLSL = `
const float K = ${f(SPIRE.K)};
const float HS = ${f(SPIRE.HS)}, RR = ${f(SPIRE.RR)}, SHAFT_H = ${f(SPIRE.SHAFT_H)};
const float CONE_R0 = ${f(SPIRE.CONE_R0)}, CONE_H = ${f(SPIRE.CONE_H)}, CONE_COS = ${f(SPIRE.CONE_COS)};
const float RB = ${f(SPIRE.RB)}, TOP = ${f(SPIRE.TOP)}, CIRC_R = ${f(SPIRE.CIRC_R)};
const float B0 = ${f(SPIRE.B0)}, BS = ${f(SPIRE.BS)}, NB = ${f(SPIRE.NB)}, BAND_HH = ${f(SPIRE.BAND_HH)}, BAND_OUT = ${f(SPIRE.BAND_OUT)}, BAND_RND = ${f(SPIRE.BAND_RND)};
const float COLLAR_R = ${f(SPIRE.COLLAR_R)}, COLLAR_H = ${f(SPIRE.COLLAR_H)}, BEAD_Y = ${f(SPIRE.BEAD_Y)}, BEAD_R = ${f(SPIRE.BEAD_R)};
const float BASE_R = ${f(SPIRE.BASE_R)}, BASE_H = ${f(SPIRE.BASE_H)};
const float FIN_Y0 = ${f(SPIRE.FIN_Y0)}, FIN_Y1 = ${f(SPIRE.FIN_Y1)}, FIN_R = ${f(SPIRE.FIN_R)}, FIN_BALL_Y = ${f(SPIRE.FIN_BALL_Y)}, FIN_BALL_R = ${f(SPIRE.FIN_BALL_R)};
`;

// TWIST_DIV lets the property check remove the correction (negative control); the page always divides.
export const SPIRE_SDF_GLSL = /* glsl */ `
#ifndef TWIST_DIV
#define TWIST_DIV L_TWIST
#endif
// The twist's Lipschitz constant at the bounding radius, computed from K and RB (raymarch-sdf.md §11).
const float L_TWIST = 0.5 * (K * RB + sqrt(K * K * RB * RB + 4.0));
mat2 rot2(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
// exact: rounded square in 2D, half size HS, corner radius RR
float sdRoundSq(vec2 p) { vec2 q = abs(p) - vec2(HS - RR); return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - RR; }
// exact: the untwisted shaft, a rounded-square prism from y = 0 to SHAFT_H
float sdPrism(vec3 q) {
  vec2 w = vec2(sdRoundSq(q.xz), abs(q.y - 0.5 * SHAFT_H) - 0.5 * SHAFT_H);
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0));
}
// the twist: rotate the section by K * y (approx on its own: it stretches distances by up to L_TWIST)
vec3 twistQ(vec3 p) { vec2 r = rot2(K * p.y) * p.xz; return vec3(r.x, p.y, r.y); }
// inverse of twistQ (to build points inside / outside the twisted shaft in the property check)
vec3 untwistQ(vec3 q) { vec2 r = rot2(-K * q.y) * q.xz; return vec3(r.x, q.y, r.y); }
// bound: twisted prism divided by the twist's Lipschitz constant at RB; valid for every point with length(p.xz) <= RB,
// which the march guarantees by clipping rays to the bounding cylinder
float sdShaft(vec3 p) { return sdPrism(twistQ(p)) / TWIST_DIV; }
// bound: distance to the cone's slanted side line in the meridian plane (exact below the apex, less above it)
float coneR(float y) { return CONE_R0 * (CONE_H - y) / CONE_H; }
float sdConeSide(vec3 p) { return (length(p.xz) - coneR(p.y)) * CONE_COS; }
// exact: capped vertical cylinder of radius r between y0 and y1
float sdCapCyl(vec3 p, float r, float y0, float y1) {
  vec2 d = vec2(length(p.xz) - r, abs(p.y - 0.5 * (y0 + y1)) - 0.5 * (y1 - y0));
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}
// bound per band: the twisted section grown by BAND_OUT (divided by L like the shaft), shaved by the grown cone, cut
// to a slab in y, with the outer edges rounded by BAND_RND (rounded intersection of the side and the slab). The
// twisted side's gradient has a vertical part, so side and slab are not orthogonal and length(max(side, slab, 0))
// can grow up to sqrt(2) times faster than the distance; the outer term is divided by sqrt(2) to stay a bound (the
// GPU property check failed on the whole field without it, and passes with it); so each band is a thick ring seated on the stone all round
// with soft edges instead of a thin sharp ribbon. As a set: only the two bands nearest in height are tested (they
// share the section, so the nearer in height is the nearer in space).
float sdBand1(vec3 p, vec3 q, float yb) {
  float side = max((sdRoundSq(q.xz) - BAND_OUT) / TWIST_DIV, sdConeSide(p) - BAND_OUT) + BAND_RND;
  float slab = abs(p.y - yb) - BAND_HH + BAND_RND;
  return length(max(vec2(side, slab), 0.0)) * 0.70710678 + min(max(side, slab), 0.0) - BAND_RND;
}
float sdBands(vec3 p) {
  float i0 = clamp(floor((p.y - B0) / BS), 0.0, NB - 1.0), i1 = min(i0 + 1.0, NB - 1.0);
  vec3 q = twistQ(p);
  return min(sdBand1(p, q, B0 + i0 * BS), sdBand1(p, q, B0 + i1 * BS));
}
// bound: the stone body = twisted shaft shaved by the cone (max of two bounds), on a plain base course (exact drum)
float sdBody(vec3 p) { return min(max(sdShaft(p), sdConeSide(p)), sdCapCyl(p, BASE_R, 0.0, BASE_H)); }
// bound: the finial spike, a slender cone in the meridian plane cut to its height range
float sdFinial(vec3 p) {
  float r = FIN_R * (FIN_Y1 - p.y) / (FIN_Y1 - FIN_Y0);
  float side = (length(p.xz) - r) * (FIN_Y1 - FIN_Y0) / length(vec2(FIN_Y1 - FIN_Y0, FIN_R));
  return max(side, max(FIN_Y0 - p.y, p.y - FIN_Y1));
}
// bound: brass parts = bands, the collar on the base course (exact), the bead near the tip and the finial with its
// ball (exact spheres, bound spike)
float sdBrass(vec3 p) {
  float d = min(sdBands(p), sdCapCyl(p, COLLAR_R, BASE_H, COLLAR_H));
  d = min(d, length(p - vec3(0.0, BEAD_Y, 0.0)) - BEAD_R);
  d = min(d, min(sdFinial(p), length(p - vec3(0.0, FIN_BALL_Y, 0.0)) - FIN_BALL_R));
  return d;
}
// bound: the whole spire (union of bounds); distance-only path for march, normals and shadows
float mapD(vec3 p) { return min(sdBody(p), sdBrass(p)); }
`;
