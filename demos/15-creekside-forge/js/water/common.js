// Creekside Forge: shared water code (B2). One set of GLSL functions for every water surface and for the caustic pass,
// so the caustics on the trough floor come from the very normal the viewer sees (recipe caustic-photon-splat).
// Techniques: rain rings (recipe rain-rings-stateless, after glsl-studies, MIT), Kelvin wake (recipe kelvin-wake,
// after glsl-studies, MIT), ring ripples and planar reflection (recipe ripple-water-reflection).

// ---- constants shared by JS (checks) and GLSL -----------------------------------------------------------------------
export const RAIN_CELL = 0.22;         // m per rain cell (one drop at a time per cell; 0.3 -> 0.22 in round 2: ~1.9x more rings)
export const RAIN_RATE = 0.85;         // drops per cell per second at full rain (≈ 9 drops per m² per second visible)
export const WAKE_CUSP_R0 = 0.30;      // tan of the angle where the wake starts to fade out
export const WAKE_CUSP_R1 = 0.35;      // tan of the angle where it is gone; theory cuts at 1/√8 = 0.3536 (19.47°)
export const wakeHalfAngleDeg = () => (Math.atan(Math.min(WAKE_CUSP_R1, 1 / Math.sqrt(8))) * 180) / Math.PI;
export const WATER_IOR = 1.333;
export const WATER_F0 = ((1 - WATER_IOR) / (1 + WATER_IOR)) ** 2;   // 0.0204

const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

/** GLSL: hashes, rain rings, flow ripples, ring ripples from a pour point, Kelvin wake, Fresnel. No uniforms inside. */
export const WATER_GLSL = /* glsl */ `
#define RAIN_CELL ${f(RAIN_CELL)}
#define RAIN_RATE ${f(RAIN_RATE)}
#define WAKE_R0 ${f(WAKE_CUSP_R0)}
#define WAKE_R1 ${f(WAKE_CUSP_R1)}
#define WATER_F0 ${WATER_F0.toFixed(5)}
float wHash(vec2 c) {                                   // integer cell -> [0,1); uint(int) keeps the bit pattern
  uvec2 q = uvec2(ivec2(floor(c)));
  uint h = q.x * 374761393u + q.y * 668265263u;
  h = (h ^ (h >> 13u)) * 1274126177u; h ^= h >> 16u;
  return float(h >> 8u) / 16777216.0;
}
// value noise with analytic derivative (x: value, yz: gradient)
vec3 wNoised(vec2 x) {
  vec2 i = floor(x), fr = fract(x);
  vec2 u = fr * fr * (3.0 - 2.0 * fr), du = 6.0 * fr * (1.0 - fr);
  float a = wHash(i), b = wHash(i + vec2(1.0, 0.0)), c = wHash(i + vec2(0.0, 1.0)), d = wHash(i + vec2(1.0, 1.0));
  return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y,
              du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
}
// Exact unpolarised Fresnel, air -> water (n = 1.333; 0.0204 at normal incidence). Not Schlick: Schlick is up to 0.06
// too low near 84 degrees, the grazing angles at which the creek is seen from the bank.
float fresnelWater(float cosI) {
  cosI = clamp(cosI, 0.0, 1.0);
  float s = sqrt(1.0 - cosI * cosI) / 1.333, cosT = sqrt(max(1.0 - s * s, 0.0));
  float rs = (cosI - 1.333 * cosT) / (cosI + 1.333 * cosT), rp = (cosT - 1.333 * cosI) / (cosT + 1.333 * cosI);
  return 0.5 * (rs * rs + rp * rp);
}

// Rain rings, stateless: p in metres (world xz), density 0..1 (env.rain), fp = metres per pixel (footprint).
// Each cell owns one drop at a time: tick = rate*t + hash(cell); a drop exists when hash(drop) < density, so rain
// thins or thickens without any ring popping when the density changes.
vec2 rainSlope(vec2 pm, float t, float density, float fpm) {
  vec2 g = vec2(0.0);
  if (density < 0.002) return g;
  vec2 p = pm / RAIN_CELL;
  float fp = fpm / RAIN_CELL;
  float fade = exp(-pow(fp * 36.0, 2.0));           // trailing ripples (2.3 cm): gone once under ~2 px
  float fadeC = exp(-pow(fp * 12.0, 2.0));          // leading crest (1.5–3 cm wide bump): survives ~3× farther
  if (fadeC < 0.01) return g;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 id = floor(p) + vec2(float(i), float(j));
    float tick = RAIN_RATE * t + wHash(id), age = fract(tick);
    vec2 ev = id + floor(tick) * 13.0;
    float on = smoothstep(0.0, 0.12, density - wHash(ev + vec2(3.0, 5.0)));
    if (on <= 0.0) continue;
    vec2 d = p - id - 0.13 - 0.74 * vec2(wHash(ev + vec2(1.0, 0.0)), wHash(ev + vec2(7.0, 2.0)));
    float r = length(d), w = r - 1.26 * age;
    float env = exp(-pow((w + 0.09) / (0.08 + 0.07 * age), 2.0));
    float ph = (59.0 + 12.0 * wHash(ev)) * w + 24.0 * w * w;
    float life = smoothstep(0.0, 0.09, age) * (1.0 - smoothstep(0.5, 0.97, age));
    float splash = 0.33 * exp(-pow((r - 0.48 * age) / 0.035, 2.0)) * exp(-21.0 * age);
    // leading crest: one smooth bump running outward (the part of a drop ring that still reads as a circle from the
    // bank, where the trailing ripples are finer than a pixel and filtered out)
    float wc = 0.07 + 0.06 * age, x = (r - 1.26 * age) / wc;
    float crest = -0.14 * x * exp(-x * x) * life;
    g += d / max(r, 1e-3) * ((0.15 * life * env * cos(ph) + splash) * fade + crest * fadeC) * on;
  }
  return g;
}

// Large rings (round 5): the heavy drops of a shower and the drips from the alders and reeds make fewer, wider rings that
// travel farther (to ~0.5 m) before they die. Their crest is 4–8 cm wide, so it survives the coarse pixels of the creek
// seen from the bank where the small rings are filtered away. Metres in, slope out; fpm = footprint (m per pixel).
vec2 rainSlopeBig(vec2 pm, float t, float density, float fpm) {
  vec2 g = vec2(0.0);
  if (density < 0.002) return g;
  const float CELL = 0.9;
  vec2 p = pm / CELL;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 id = floor(p) + vec2(float(i), float(j));
    float tick = 0.32 * t + wHash(id + vec2(41.0, 17.0)), age = fract(tick);
    vec2 ev = id + floor(tick) * 13.0 + vec2(91.0, 37.0);
    float on = smoothstep(0.0, 0.12, density * 0.8 - wHash(ev + vec2(3.0, 5.0)));
    if (on <= 0.0) continue;
    vec2 d = (p - id - 0.25 - 0.5 * vec2(wHash(ev + vec2(1.0, 0.0)), wHash(ev + vec2(7.0, 2.0)))) * CELL;
    float r = length(d);
    float front = 0.06 + 0.5 * age, wc = 0.03 + 0.045 * age;
    float x = (r - front) / wc, x2 = (r - front + 2.2 * wc) / (0.8 * wc);
    float life = smoothstep(0.0, 0.06, age) * (1.0 - smoothstep(0.45, 0.95, age)) * (1.0 - 0.5 * age);
    float fade = exp(-pow(fpm / wc * 0.45, 2.0));
    // leading crest and one weaker trailing trough-crest pair behind it
    float s = (-0.24 * x * exp(-x * x) + 0.1 * x2 * exp(-x2 * x2)) * life * fade;
    g += d / max(r, 1e-3) * s * on;
  }
  return g;
}

// Splash crowns of the drops: a brief bright speck where each drop lands (first ~70 ms of its life). The speck keeps
// its energy when it is smaller than a pixel (radius grows with the footprint, brightness falls as 1/r²), so far
// water shows a faint glitter instead of flickering dots.
float rainSpark(vec2 pm, float t, float density, float fpm) {
  if (density < 0.002) return 0.0;
  vec2 p = pm / RAIN_CELL;
  float rad = max(0.012, 1.3 * fpm) / RAIN_CELL, k = pow(0.012 / RAIN_CELL / rad, 2.0);
  float s = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 id = floor(p) + vec2(float(i), float(j));
    float tick = RAIN_RATE * t + wHash(id), age = fract(tick);
    if (age > 0.08) continue;
    vec2 ev = id + floor(tick) * 13.0;
    float on = smoothstep(0.0, 0.12, density - wHash(ev + vec2(3.0, 5.0)));
    vec2 d = p - id - 0.13 - 0.74 * vec2(wHash(ev + vec2(1.0, 0.0)), wHash(ev + vec2(7.0, 2.0)));
    s += on * exp(-dot(d, d) / (rad * rad)) * (1.0 - age / 0.08);
  }
  return s * k;
}

// Slow flow ripples: creek coordinates (s along the flow, v across, metres), scrolled downstream. Returns d h/d(s,v).
vec2 flowSlope(vec2 sv, float t, float speed, float fpm) {
  vec2 g = vec2(0.0);
  vec2 q = sv + vec2(speed * t, 0.0);
  vec3 n1 = wNoised(q * vec2(1.6, 2.4) + vec2(0.0, 0.3 * sin(0.21 * t)));
  vec3 n2 = wNoised(q * vec2(4.1, 5.3) + vec2(17.0, 3.0) + vec2(0.11 * t, 0.0));
  vec3 n3 = wNoised(q * vec2(11.0, 13.0) + vec2(-5.0, 9.0) - vec2(0.0, 0.25 * t));
  g += n1.yz * vec2(1.6, 2.4) * 0.0045;
  g += n2.yz * vec2(4.1, 5.3) * 0.0016;
  g += n3.yz * vec2(11.0, 13.0) * 0.0005 * exp(-pow(fpm * 40.0, 2.0));
  return g;
}

// Ring ripples from a steady pour (trough spout): capillary-gravity dispersion, falling with distance.
vec2 pourSlope(vec2 p, vec2 c, float t, float strength, float fpm) {
  vec2 d = p - c; float r = length(d) + 1e-4;
  float rr = r + 0.004 * sin(atan(d.y, d.x) * 5.0 + 1.7) * (1.0 + r * 10.0);
  float s = 0.0;
  for (int k = 0; k < 3; k++) {
    float kk = 70.0 + 55.0 * float(k);                  // rad/m: wavelengths 9, 5, 3.5 cm
    float om = sqrt(9.81 * kk + 7.3e-5 * kk * kk * kk);   // capillary-gravity dispersion
    float fade = exp(-pow(kk * fpm * 0.35, 2.0));
    float amp = 0.0011 / (1.0 + float(k)) * fade;
    s += -amp * kk * sin(kk * rr - om * t + float(k) * 1.3);
  }
  float att = strength * exp(-r * 2.2) / (1.0 + r * 9.0) * smoothstep(0.0, 0.02, r);
  return s * att * d / r;
}

// Kelvin wake height (unit amplitude): q in mover-local metres (q.y forward, wake at q.y < 0), U speed (m/s),
// px metres per pixel. Two stationary-phase roots: transverse and divergent waves inside the 19.47-degree wedge.
float kelvin(vec2 q, float U, float px) {
  float X = max(-q.y, 0.01), Y = abs(q.x), r = Y / X;
  float s = 1.0 - 8.0 * r * r; if (s <= 0.0) return 0.0;
  float root = sqrt(s), kappa = 9.81 / (U * U);
  float kt = 2.0 * r / (1.0 + root), kd = min(4.0, (1.0 + root) / max(4.0 * r, 1e-3));
  float pt = kappa * sqrt(1.0 + kt * kt) * (X - Y * kt), pd = kappa * sqrt(1.0 + kd * kd) * (X - Y * kd);
  float ft = exp(-pow(kappa * px * (1.0 + kt * kt), 2.0)), fd = exp(-pow(kappa * px * (1.0 + kd * kd), 2.0));
  float lam = 6.2832 / kappa;
  float env = smoothstep(0.1, 0.8, X / lam) * (1.0 - smoothstep(WAKE_R0, WAKE_R1, r)) / sqrt(1.0 + X / lam);
  env *= exp(-X / 2.2);                                  // a small duck's wake dies out within a couple of metres
  return env * (0.6 * sin(pt) * ft + 0.4 * sin(pd) * fd * smoothstep(0.05, 0.3, r));
}
// slope of the wake in world xz: mover at m.xy, forward fw (unit, world xz), speed U, amplitude A (m)
vec2 wakeSlope(vec2 p, vec2 m, vec2 fw, float U, float A, float px) {
  vec2 d = p - m; vec2 rt = vec2(fw.y, -fw.x);
  vec2 q = vec2(dot(d, rt), dot(d, fw));
  if (A <= 0.0 || q.y > 0.05 || q.y < -3.5 || abs(q.x) > 0.42 * (-q.y) + 0.06) return vec2(0.0);
  float e = max(px, 0.003);
  float h0 = kelvin(q, U, px), hx = kelvin(q + vec2(e, 0.0), U, px), hy = kelvin(q + vec2(0.0, e), U, px);
  vec2 gl = A * vec2(hx - h0, hy - h0) / e;               // local slope
  return gl.x * rt + gl.y * fw;
}
`;

/** Rough sky radiance (linear, scene units) for surfaces that cannot see the planar reflection. Tries the sky module,
 *  then hemisphere / ambient lights (radiance = E/π of a uniform sky), then a flat background colour, then a default. */
export function estimateSkyRadiance(ctx, out) {
  const ls = ctx.modules.lights?.sky;
  if (ls && ls.zenith && ls.horizon && ls.zenith.isColor) {        // B5 sky model, radiance in scene units
    out.set((ls.zenith.r + ls.horizon.r) / 2, (ls.zenith.g + ls.horizon.g) / 2, (ls.zenith.b + ls.horizon.b) / 2);
    if (out.x + out.y + out.z > 0) return 'lights.sky';
  }
  const fogc = ctx.scene.fog?.color;
  if (fogc && fogc.r + fogc.g + fogc.b > 0) { out.set(fogc.r / 0.8, fogc.g / 0.8, fogc.b / 0.8); return 'fog'; }
  let r = 0, g = 0, b = 0, n = 0;
  ctx.scene.traverse((o) => {
    if (!o.visible) return;
    if (o.isHemisphereLight) { r += o.color.r * o.intensity / Math.PI; g += o.color.g * o.intensity / Math.PI; b += o.color.b * o.intensity / Math.PI; n++; }
    else if (o.isAmbientLight) { r += o.color.r * o.intensity / Math.PI; g += o.color.g * o.intensity / Math.PI; b += o.color.b * o.intensity / Math.PI; n++; }
  });
  if (n) { out.set(r, g, b); return 'lights'; }
  const bg = ctx.scene.background;
  if (bg && bg.isColor) { out.copy(bg); return 'background'; }
  out.set(0.055, 0.068, 0.085);                 // #5d6b7a-ish dusk sky at unit exposure (documented default)
  return 'default';
}

/** The strongest directional light (caustics, glints). Looks at ctx.modules.lights first, then the scene. */
export function findKeyLight(ctx) {
  const L = ctx.modules.lights;
  for (const k of ['sun', 'key', 'moon', 'keyLight', 'sunLight', 'dir']) {
    const o = L?.[k];
    if (o && o.isDirectionalLight) return o;
  }
  let best = null, bi = 0;
  ctx.scene.traverse((o) => { if (o.isDirectionalLight && o.visible && o.intensity > bi) { best = o; bi = o.intensity; } });
  return best;
}

/** Duck path: arc-length parametrised closed loop from layout.duckPath; pose(t) -> { x, z, fx, fz, heading, s }. */
export function makeDuckPath(layout, speed) {
  const P = layout.duckPath.points, n = P.length;
  const cum = [0];
  for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const L = cum[n];
  const at = (s) => {
    s = ((s % L) + L) % L;
    let lo = 0, hi = n;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const a = P[lo], b = P[(lo + 1) % n], f = (s - cum[lo]) / Math.max(1e-6, cum[lo + 1] - cum[lo]);
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  };
  const out = { x: 0, z: 0, fx: 0, fz: 1, heading: 0, s: 0, turn: 0 };
  function pose(t) {
    const s = speed * t;
    const p = at(s), a = at(s - 0.25), b = at(s + 0.25), c = at(s + 0.75);
    let fx = b[0] - a[0], fz = b[1] - a[1]; const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
    const gx = c[0] - p[0], gz = c[1] - p[1];
    out.turn = (fx * gz - fz * gx) / (Math.hypot(gx, gz) || 1);    // + left turn ahead (body leans a little)
    out.x = p[0]; out.z = p[1]; out.fx = fx; out.fz = fz; out.heading = Math.atan2(fx, fz); out.s = s;
    return out;
  }
  return { pose, length: L };
}

/** Duck cruising speed (m/s). The layout's 0.22 m/s is below the 0.23 m/s minimum phase speed of water waves, where a
 *  real duck leaves no Kelvin wedge; a slow mallard cruise of 0.35 m/s gives a 7.8 cm transverse wavelength. */
export const duckSpeed = (layout) => Math.max(layout.duckPath.speed || 0.22, 0.35);

/** Fog helpers for custom shaders: compute fogFactor like three's fog_fragment, into a float. */
export const FOG_FACTOR_GLSL = /* glsl */ `
float waterFogFactor() {
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      return 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      return smoothstep(fogNear, fogFar, vFogDepth);
    #endif
  #else
    return 0.0;
  #endif
}`;
