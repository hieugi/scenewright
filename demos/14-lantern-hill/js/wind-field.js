// wind-field.js — stateless gusty wind for vegetation, hanging parts and particles in scenewright-procedural.
// Runs in Node and browsers, no dependencies. Tested in tests/wind-field.test.mjs.
//
// Contains: a gust whose response is computed in closed form (lag behind the gust, recoil past rest when it drops,
// no per-frame state, so any frame can be rendered in any order and the motion loops), travelling gust fronts sampled
// at each instance's rest anchor, per-ID traits (gain, phase, delay), a bend + twist deformation with exact normals
// (inverse-transpose Jacobian) and an exact inverse map for SDFs, plus a scene wind velocity and a midpoint advection
// step for particles.
//
// Adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies), `common/wind.glsl` and
// `common/WIND.md`: the harmonic damped-spring gust, its default constants, the three-gust envelope, the per-ID trait
// ranges, the velocity field and the march-scale bound. Changed for scenewright: our own integer hash (the one in
// procgen-core.js), a cantilever bend profile whose tip keeps leaning, natural frequency and damping as options.
//
// The shader version is WIND_FIELD_GLSL at the end (GLSL ES 3.00: WebGL2, Three.js onBeforeCompile / ShaderMaterial).
// Keep both in sync. For WGSL / TSL, port the GLSL line by line; the JS functions are the reference for tests.

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// ---------------------------------------------------------------------------------------------------------------
// Gust response in closed form
// ---------------------------------------------------------------------------------------------------------------
// The gust load over one period is ((1 − cos φ)/2)^4 = (35 − 56 cos φ + 28 cos 2φ − 8 cos 3φ + cos 4φ) / 128: a smooth
// pulse that is near zero for most of the period. A damped spring driven by cos(nφ) settles to a response with its own
// gain and phase lag per harmonic, so summing the five responses gives the spring's motion under the gust without
// integrating anything. The constant term passes with gain 1, so the time-average of the bend equals the average load.

export const GUST_DEFAULTS = Object.freeze({ natural: 3.35, damping: 0.24 });

/** Steady response of a unit spring (natural frequency = `natural` × gust frequency) to cos(n·phase). */
export function springHarmonic(phase, n, natural = GUST_DEFAULTS.natural, damping = GUST_DEFAULTS.damping) {
  const r = n / natural, re = 1 - r * r, loss = 2 * damping * r;
  return (re * Math.cos(n * phase) + loss * Math.sin(n * phase)) / (re * re + loss * loss);
}

/** Gust load in 0–1 at a time: the force the wind applies, before the plant's response. */
export function gustLoad(seconds, period) {
  if (!(period > 0)) return 0;
  const phase = TAU * (((seconds % period) + period) % period) / period;
  const g = 0.5 - 0.5 * Math.cos(phase);
  return g * g * g * g;
}

/**
 * Response to one gust per `period` seconds. Returns { bend, twist, flex }:
 * bend: dimensionless bend (mean = 35/128 × strength), twist: roll in radians, flex: edge flutter in −1..1.
 */
export function gustResponse(seconds, period, strength, flutterPhase = 0, opts = {}) {
  const s = clamp(strength, 0, 1);
  if (s === 0 || !(period > 0)) return { bend: 0, twist: 0, flex: 0 };
  const { natural, damping } = { ...GUST_DEFAULTS, ...opts };
  const phase = TAU * (((seconds % period) + period) % period) / period;
  const h = (n) => springHarmonic(phase, n, natural, damping);
  const bend = (35 - 56 * h(1) + 28 * h(2) - 8 * h(3) + h(4)) / 128;
  const g = 0.5 - 0.5 * Math.cos(phase), load = s * g * g * g * g;
  const t = clamp((load - 0.18) / (0.76 - 0.18), 0, 1), flutter = t * t * (3 - 2 * t);
  return {
    bend: s * bend,
    twist: 0.16 * load + 0.43 * flutter * Math.sin(8 * phase + flutterPhase - 0.55),
    flex: flutter * Math.sin(8 * phase + flutterPhase - 1.18),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Per-instance traits and travelling gust fronts
// ---------------------------------------------------------------------------------------------------------------

/** Deterministic 0–1 trait for a persistent integer ID and a stream number (same integer hash as procgen-core). */
export function windTrait(id, stream) {
  let h = (Math.imul(id >>> 0, 374761393) + Math.imul(stream >>> 0, 668265263) + 1274126177) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h >>> 8) / 16777216;
}

/**
 * Gust felt by one instance. anchorWorld: rest attachment in world space. waveVector: downwind direction divided by
 * the distance between gust fronts (cycles per world unit); zero = everything at once. id: persistent integer.
 * One gust per period; the strength envelope repeats after three gusts.
 */
export function instanceGust(seconds, period, strength, anchorWorld, waveVector, id, opts = {}) {
  if (!(period > 0) || !(strength > 0)) return { bend: 0, twist: 0, flex: 0 };
  const cycles = (((seconds % (3 * period)) + 3 * period) % (3 * period)) / period
    - (anchorWorld[0] * waveVector[0] + anchorWorld[1] * waveVector[1] + anchorWorld[2] * waveVector[2]);
  const envelope = 0.84 + 0.16 * Math.cos((TAU / 3) * cycles);
  const lag = 0.035 * (windTrait(id, 0) - 0.5);
  const r = gustResponse((cycles - lag) * period, period, clamp(strength, 0, 1) * envelope, TAU * windTrait(id, 1), opts);
  const gain = 0.82 + 0.36 * windTrait(id, 2), roll = 0.75 + 0.5 * windTrait(id, 3);
  return { bend: r.bend * gain, twist: r.twist * roll, flex: r.flex * roll };
}

// ---------------------------------------------------------------------------------------------------------------
// Bend + twist deformation about one attachment axis
// ---------------------------------------------------------------------------------------------------------------
// Frame columns: x = side, y = bend direction, z = axis from the attachment to the free end (orthonormal).
// pose = [bend, twist]: tip displacement along y in object units, tip roll in radians at the end of `span`.
// Bend profile: cantilever u²(3 − u)/2 (zero slope at the root, the tip leans), continued straight past the span.
// Twist profile: smoothstep(u), held constant past the span.

const v3 = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]; },
};
export { v3 };

/** Orthonormal frame [x, y, z] from an axis (root → tip) and a bend direction; falls back when they are parallel. */
export function windFrame(axis, direction) {
  const z = Math.hypot(...axis) > 0 ? v3.norm(axis) : [0, 0, 1];
  let y = v3.sub(direction, v3.scale(z, v3.dot(direction, z)));
  if (v3.dot(y, y) <= 1e-10 * Math.max(v3.dot(direction, direction), 1e-30)) {
    const ref = Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    y = v3.sub(ref, v3.scale(z, v3.dot(ref, z)));
  }
  y = v3.norm(y);
  return [v3.cross(y, z), y, z];
}
const toLocal = (F, p) => [v3.dot(F[0], p), v3.dot(F[1], p), v3.dot(F[2], p)];
const toWorld = (F, q) => v3.add(v3.add(v3.scale(F[0], q[0]), v3.scale(F[1], q[1])), v3.scale(F[2], q[2]));

/** Profiles at u = z/span: [bend, bend slope du, twist, twist slope du]. */
export function windProfile(u) {
  if (u <= 0) return [0, 0, 0, 0];
  const b = u <= 1 ? 0.5 * u * u * (3 - u) : 1 + 1.5 * (u - 1);
  const db = u <= 1 ? 1.5 * u * (2 - u) : 1.5;
  const w = u >= 1 ? 1 : u * u * (3 - 2 * u), dw = u >= 1 ? 0 : 6 * u * (1 - u);
  return [b, db, w, dw];
}
const rot = (x, y, a) => { const c = Math.cos(a), s = Math.sin(a); return [c * x - s * y, s * x + c * y]; };

export function windDeform(point, anchor, frame, span, pose) {
  if (!(span > 0) || (pose[0] === 0 && pose[1] === 0)) return point.slice();
  const p = toLocal(frame, v3.sub(point, anchor));
  if (p[2] <= 0) return point.slice();
  const [b, , w] = windProfile(p[2] / span);
  const [x, y] = rot(p[0], p[1], pose[1] * w);
  return v3.add(anchor, toWorld(frame, [x, y + pose[0] * b, p[2]]));
}

/** Deformed unit normal from the REST point and REST unit normal (inverse-transpose Jacobian of windDeform). */
export function windDeformNormal(point, normal, anchor, frame, span, pose) {
  if (!(span > 0) || (pose[0] === 0 && pose[1] === 0)) return normal.slice();
  const p = toLocal(frame, v3.sub(point, anchor));
  if (p[2] <= 0) return normal.slice();
  const [, db, w, dw] = windProfile(p[2] / span);
  const angle = pose[1] * w;
  const radial = rot(p[0], p[1], angle);
  const shear = [(pose[1] * dw / span) * -radial[1], (pose[1] * dw / span) * radial[0] + pose[0] * db / span];
  const n = toLocal(frame, normal);
  const nxy = rot(n[0], n[1], angle);
  return v3.norm(toWorld(frame, [nxy[0], nxy[1], n[2] - (nxy[0] * shear[0] + nxy[1] * shear[1])]));
}

/** Exact inverse of windDeform: the rest point an SDF should be evaluated at. */
export function windRestPoint(point, anchor, frame, span, pose) {
  if (!(span > 0) || (pose[0] === 0 && pose[1] === 0)) return point.slice();
  const p = toLocal(frame, v3.sub(point, anchor));
  if (p[2] <= 0) return point.slice();
  const [b, , w] = windProfile(p[2] / span);
  const [x, y] = rot(p[0], p[1] - pose[0] * b, -pose[1] * w);
  return v3.add(anchor, toWorld(frame, [x, y, p[2]]));
}

/**
 * Factor (0–1] for the safe step of a sphere-traced SDF evaluated through windRestPoint. queryRadius bounds the
 * distance from the axis over the whole marched region. 1.5 is the largest slope of both profiles.
 */
export function windMarchScale(queryRadius, span, pose) {
  if (!(span > 0)) return 1;
  const s = (1.5 / span) * (Math.abs(pose[0]) + Math.abs(pose[1]) * (Math.max(0, queryRadius) + Math.abs(pose[0])));
  return 2 / (Math.sqrt(4 + s * s) + s);
}

// ---------------------------------------------------------------------------------------------------------------
// Scene wind velocity (particles, smoke, dust) and midpoint advection
// ---------------------------------------------------------------------------------------------------------------
// field = { meanVelocity: [x,y,z] units/s, up: [x,y,z], period: s, wavelength: units between fronts,
//           gustiness: 0–1 (along-wind speed swing), eddies: 0–1 (crosswind and lift) }.
// The time-average at a fixed point is meanVelocity; the pattern repeats after three gust periods.

export function windVelocity(field, p, seconds) {
  const U = field.meanVelocity, speed = Math.hypot(...U);
  if (speed === 0 || !(field.period > 0) || !(field.wavelength > 0) || (field.gustiness <= 0 && field.eddies <= 0)) return U.slice();
  const F = windFrame(U, field.up);
  const q = v3.scale(toLocal(F, p), 1 / field.wavelength);
  const time = (((seconds % (3 * field.period)) + 3 * field.period) % (3 * field.period)) / field.period;
  const front = TAU * (time - q[2]);
  let crest = 0.5 - 0.5 * Math.cos(front); crest *= crest; crest *= crest;
  const along = 1 + clamp(field.gustiness, 0, 1) * (crest - 35 / 128);
  const lateral = 0.32 * Math.sin(front / 3 + TAU * 0.45 * q[1]) + 0.13 * Math.sin(2 * front + TAU * 1.7 * q[1]);
  const lift = 0.12 * Math.sin((2 * front) / 3 + TAU * 0.8 * q[0]) + 0.05 * Math.sin(3 * front - TAU * 1.4 * q[0]);
  const e = speed * clamp(field.eddies, 0, 1);
  return v3.add(v3.scale(U, along), v3.add(v3.scale(F[0], e * lateral), v3.scale(F[1], e * lift)));
}

/** One midpoint step of a passive tracer; negative dt traces back (semi-Lagrangian density lookup). */
export function windAdvect(field, p, seconds, dt) {
  const mid = v3.add(p, v3.scale(windVelocity(field, p, seconds), 0.5 * dt));
  return v3.add(p, v3.scale(windVelocity(field, mid, seconds + 0.5 * dt), dt));
}

// ---------------------------------------------------------------------------------------------------------------
// GLSL ES 3.00 (prepend after the version / precision lines; no uniforms, the caller owns time and units)
// ---------------------------------------------------------------------------------------------------------------
// Override WIND_NATURAL (natural frequency / gust frequency) and WIND_DAMPING with #define before the chunk.
// Typical vertex use, one sample per instance (all vertices of a plant share it):
//   vec3 g = windInstanceGust(uTime, 5.0, uWind, anchorWorld, windDir / 12.0, uint(aWindId));
//   vec2 pose = vec2(0.25 * span * g.x, 0.6 * g.y);
//   mat3 F = windFrame(vec3(0, 1, 0), windDirLocal);
//   transformed = windDeform(position, vec3(0), F, span, pose);
//   objectNormal = windDeformNormal(position, normal, vec3(0), F, span, pose);

export const WIND_FIELD_GLSL = /* glsl */ `
#ifndef WIND_NATURAL
#define WIND_NATURAL 3.35
#endif
#ifndef WIND_DAMPING
#define WIND_DAMPING 0.24
#endif
float windSpringHarmonic(float phase, float n) {
  float r = n / float(WIND_NATURAL), re = 1.0 - r * r, loss = 2.0 * float(WIND_DAMPING) * r;
  return (re * cos(n * phase) + loss * sin(n * phase)) / (re * re + loss * loss);
}
vec3 windGustResponse(float seconds, float period, float strength, float flutterPhase) {
  float s = clamp(strength, 0.0, 1.0);
  if (s == 0.0 || period <= 0.0) return vec3(0.0);
  float phase = 6.28318530718 * (mod(seconds, period) / period);
  float bend = (35.0 - 56.0 * windSpringHarmonic(phase, 1.0) + 28.0 * windSpringHarmonic(phase, 2.0)
              - 8.0 * windSpringHarmonic(phase, 3.0) + windSpringHarmonic(phase, 4.0)) / 128.0;
  float g = 0.5 - 0.5 * cos(phase); g *= g; g *= g;
  float load = s * g, flutter = smoothstep(0.18, 0.76, load);
  return vec3(s * bend,
              0.16 * load + 0.43 * flutter * sin(8.0 * phase + flutterPhase - 0.55),
              flutter * sin(8.0 * phase + flutterPhase - 1.18));
}
float windTrait(uint id, uint stream) {
  uint h = id * 374761393u + stream * 668265263u + 1274126177u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  h ^= h >> 16u;
  return float(h >> 8u) / 16777216.0;
}
vec3 windInstanceGust(float seconds, float period, float strength, vec3 anchorWorld, vec3 waveVector, uint id) {
  if (period <= 0.0 || strength <= 0.0) return vec3(0.0);
  float cycles = mod(seconds, 3.0 * period) / period - dot(anchorWorld, waveVector);
  float envelope = 0.84 + 0.16 * cos(2.09439510239 * cycles);
  float lag = 0.035 * (windTrait(id, 0u) - 0.5);
  vec3 r = windGustResponse((cycles - lag) * period, period, clamp(strength, 0.0, 1.0) * envelope,
                            6.28318530718 * windTrait(id, 1u));
  r.x *= 0.82 + 0.36 * windTrait(id, 2u);
  r.yz *= 0.75 + 0.5 * windTrait(id, 3u);
  return r;
}
mat3 windFrame(vec3 axis, vec3 direction) {
  vec3 z = length(axis) > 0.0 ? normalize(axis) : vec3(0.0, 0.0, 1.0);
  vec3 y = direction - z * dot(direction, z);
  if (dot(y, y) <= 1e-10 * max(dot(direction, direction), 1e-30)) {
    vec3 ref = abs(z.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    y = ref - z * dot(ref, z);
  }
  y = normalize(y);
  return mat3(cross(y, z), y, z);
}
vec4 windProfile(float u) {
  if (u <= 0.0) return vec4(0.0);
  float b = u <= 1.0 ? 0.5 * u * u * (3.0 - u) : 1.0 + 1.5 * (u - 1.0);
  float db = u <= 1.0 ? 1.5 * u * (2.0 - u) : 1.5;
  float w = u >= 1.0 ? 1.0 : u * u * (3.0 - 2.0 * u), dw = u >= 1.0 ? 0.0 : 6.0 * u * (1.0 - u);
  return vec4(b, db, w, dw);
}
vec2 windRot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
vec3 windDeform(vec3 point, vec3 anchor, mat3 F, float span, vec2 pose) {
  if (span <= 0.0 || all(equal(pose, vec2(0.0)))) return point;
  vec3 p = transpose(F) * (point - anchor);
  if (p.z <= 0.0) return point;
  vec4 pr = windProfile(p.z / span);
  p.xy = windRot(p.xy, pose.y * pr.z) + vec2(0.0, pose.x * pr.x);
  return anchor + F * p;
}
vec3 windDeformNormal(vec3 point, vec3 normal, vec3 anchor, mat3 F, float span, vec2 pose) {
  if (span <= 0.0 || all(equal(pose, vec2(0.0)))) return normal;
  vec3 p = transpose(F) * (point - anchor);
  if (p.z <= 0.0) return normal;
  vec4 pr = windProfile(p.z / span);
  float angle = pose.y * pr.z;
  vec2 radial = windRot(p.xy, angle);
  vec2 shear = (pose.y * pr.w / span) * vec2(-radial.y, radial.x) + vec2(0.0, pose.x * pr.y / span);
  vec3 n = transpose(F) * normal;
  n.xy = windRot(n.xy, angle);
  n.z -= dot(n.xy, shear);
  return normalize(F * n);
}
vec3 windRestPoint(vec3 point, vec3 anchor, mat3 F, float span, vec2 pose) {
  if (span <= 0.0 || all(equal(pose, vec2(0.0)))) return point;
  vec3 p = transpose(F) * (point - anchor);
  if (p.z <= 0.0) return point;
  vec4 pr = windProfile(p.z / span);
  p.xy = windRot(p.xy - vec2(0.0, pose.x * pr.x), -pose.y * pr.z);
  return anchor + F * p;
}
float windMarchScale(float queryRadius, float span, vec2 pose) {
  if (span <= 0.0) return 1.0;
  float s = (1.5 / span) * (abs(pose.x) + abs(pose.y) * (max(0.0, queryRadius) + abs(pose.x)));
  return 2.0 / (sqrt(4.0 + s * s) + s);
}
struct WindField { vec3 meanVelocity; vec3 up; float period; float wavelength; float gustiness; float eddies; };
vec3 windVelocity(WindField f, vec3 p, float seconds) {
  float speed = length(f.meanVelocity);
  if (speed == 0.0 || f.period <= 0.0 || f.wavelength <= 0.0 || (f.gustiness <= 0.0 && f.eddies <= 0.0))
    return f.meanVelocity;
  mat3 B = windFrame(f.meanVelocity, f.up);
  vec3 q = transpose(B) * p / f.wavelength;
  float time = mod(seconds, 3.0 * f.period) / f.period;
  float front = 6.28318530718 * (time - q.z);
  float crest = 0.5 - 0.5 * cos(front); crest *= crest; crest *= crest;
  float along = 1.0 + clamp(f.gustiness, 0.0, 1.0) * (crest - 35.0 / 128.0);
  float lateral = 0.32 * sin(front / 3.0 + 6.28318530718 * 0.45 * q.y) + 0.13 * sin(2.0 * front + 6.28318530718 * 1.7 * q.y);
  float lift = 0.12 * sin(2.0 * front / 3.0 + 6.28318530718 * 0.8 * q.x) + 0.05 * sin(3.0 * front - 6.28318530718 * 1.4 * q.x);
  return f.meanVelocity * along + speed * clamp(f.eddies, 0.0, 1.0) * (B[0] * lateral + B[1] * lift);
}
vec3 windAdvect(WindField f, vec3 p, float seconds, float dt) {
  vec3 mid = p + (0.5 * dt) * windVelocity(f, p, seconds);
  return p + dt * windVelocity(f, mid, seconds + 0.5 * dt);
}
`;
