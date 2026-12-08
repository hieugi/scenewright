// Property checks for SDF building blocks, run on the GPU with scenewright-director scripts/glsl-check.mjs
// (references/raymarch-sdf.md §11 "Exact, bound or approximate"). One test group per channel of a 64x32 RGBA8 target;
// each pixel tries other random inputs; all white = pass. CHECK_BREAK flips one group so it must fail (negative control).
//
//   tb-run.sh glsl-check.mjs templates/sdf-props.glsl        expect: PASS, every negative control "fails as it should"
//
// R  exact:  an exact SDF (box) projects a point onto its surface: q = p - d(p) * grad d(p) gives |d(q)| ~ 0, |grad| ~ 1.
// G  signs:  points built inside / outside the twisted box get negative / positive distances.
// B  bound:  the twisted box divided by its Lipschitz constant L never changes faster than the distance between points
//            (|d(a) - d(b)| <= |a - b|); without the division (the control) it does, which is why rays overshoot.
// A  approx: polynomial smooth union stays between min(a, b) - k/4 and min(a, b), the band it is documented for.
// To check your own block: replace the function, keep the property, keep a control that must fail.
// Idea (exactness tiers, property tests by projection, Lipschitz and sign) adapted from shader-skills (Gökay Aydoğan,
// MIT, https://github.com/gokayfem/shader-skills), AGENTS.md "Rules for library code"; code is the suite's own.

uvec3 pcg3d(uvec3 v) { // integer hash (Jarzynski and Olano 2020)
  v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v;
}
vec3 rnd3(uint i) { return vec3(pcg3d(uvec3(uvec2(gl_FragCoord.xy), i))) * (1.0 / 4294967295.0); }

const vec3 B = vec3(0.5, 0.8, 0.3);   // box half size
const float K = 3.0;                  // twist rate, radians per unit of height
const float R_MAX = 1.2;              // radius of the region the bound is valid in (all test points are inside it)

float sdBox(vec3 p, vec3 b) { vec3 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }
vec3 twist(vec3 p) { float c = cos(K * p.y), s = sin(K * p.y); return vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z); }
vec3 untwist(vec3 p) { float c = cos(K * p.y), s = sin(K * p.y); return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }
// Largest stretch of the twist inside radius R: Jacobian = rotation * [[1,0,a],[0,1,b],[0,0,1]], |(a,b)| = K r.
float twistLipschitz(float r) { float v = K * r; return 0.5 * (v + sqrt(v * v + 4.0)); }
float sdTwistBox(vec3 p, bool corrected) { float d = sdBox(twist(p), B); return corrected ? d / twistLipschitz(R_MAX) : d; }
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }

vec3 gradBox(vec3 p) {
  const float e = 1e-3;
  return vec3(sdBox(p + vec3(e, 0, 0), B) - sdBox(p - vec3(e, 0, 0), B), sdBox(p + vec3(0, e, 0), B) - sdBox(p - vec3(0, e, 0), B),
              sdBox(p + vec3(0, 0, e), B) - sdBox(p - vec3(0, 0, e), B)) / (2.0 * e);
}
float brk(int c) { return CHECK_BREAK == c ? 1.0 : 0.0; }
out vec4 fragColor;

void main() {
  bool r = true, g = true, b = true, a = true;
  for (uint i = 0u; i < 16u; i++) {
    vec3 u = rnd3(i), w = rnd3(i + 100u);
    // R: points outside the box (shell 0.05..0.6 beyond it); exact SDF => projection lands on the surface.
    // The shell starts beyond the corner radius, length(B), not beyond a face: a shell sized from a face or radius
    // reaches inside near the corners, where the gradient jumps and the |grad| = 1 test fails on a correct SDF.
    vec3 dir = normalize(w * 2.0 - 1.0 + 1e-3);
    vec3 p = dir * (length(B) + 0.05 + 0.55 * u.x);
    float d = sdBox(p, B);
    vec3 gr = gradBox(p);
    vec3 q = p - d * gr * (1.0 - 0.5 * brk(0));
    r = r && abs(sdBox(q, B)) < 2e-3 && abs(length(gr) - 1.0) < 2e-3;
    // G: inside point of the undeformed box, mapped back through the twist; outside point likewise
    vec3 qi = (u * 2.0 - 1.0) * B * 0.9, qo = qi; qo.x = sign(qo.x + 1e-6) * (B.x * 1.1 + 0.3 * w.x);
    float di = sdTwistBox(untwist(qi), true), dout = sdTwistBox(untwist(qo), true);
    g = g && (di < 0.0) != (brk(1) > 0.5) && dout > 0.0;
    // B: pairs near the edge of radius R_MAX (the twist stretches most there), random offset directions
    float ang = 6.2831853 * u.x, rad = R_MAX * (0.9 + 0.099 * u.z);
    vec3 pa = vec3(rad * cos(ang), u.y * 2.0 - 1.0, rad * sin(ang));
    vec3 off = normalize(w * 2.0 - 1.0 + 1e-3) * 0.01;
    vec3 pb = pa + off;
    if (length(pa.xz) < R_MAX && length(pb.xz) < R_MAX) {
      bool corrected = brk(2) < 0.5;
      b = b && abs(sdTwistBox(pa, corrected) - sdTwistBox(pb, corrected)) <= length(off) * 1.001;
    }
    // A: smooth union band
    float s1 = (u.x - 0.5) * 2.0, s2 = (w.y - 0.5) * 2.0, k = 0.05 + 0.4 * w.z;
    float sm = smin(s1, s2, k), lo = min(s1, s2) - k * (0.25 - 0.125 * brk(3));
    a = a && sm <= min(s1, s2) + 1e-6 && sm >= lo - 1e-6;
  }
  fragColor = vec4(r, g, b, a);
}
