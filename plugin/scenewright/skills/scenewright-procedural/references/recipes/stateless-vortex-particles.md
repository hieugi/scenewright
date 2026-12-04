# Stateless GPU particles: vortex, swirl, ember storm, galaxy

Read this when: many particles (10 k–200 k) should swirl, spiral into a centre, drift as embers or form a galaxy, with
no per-frame CPU work.
Owner: scenewright-procedural. Related: `references/perf.md` (budgets), `references/threejs.md` (shader patches),
`recipes/spark-fringe-2d.md` (2D alternative).

## When to use
Decorative particle motion that needs no collisions or interaction memory: each particle's position is a pure
function of time and its own seed. Interactive particles that remember velocity need a simulation instead.

## Principle and why
- **Life phase** `u = fract(t·rate + seed)`: each particle loops forever; born at `u = 0`, dies at `u = 1`, reborn
  elsewhere because the next loop uses a new hash of `(seed, floor(t·rate + seed))`.
- **Angle as a function of radius only:** with the radius shrinking over life, `θ = θ₀ + K·(1/r − 1/r_max)` spins
  inner particles faster (Kepler-like) and keeps the motion continuous with no integration. A term proportional to
  `r_max − r` adds spiral arms.
- **Fade at both ends of life** (size and alpha) to hide the respawn jump.
- Draw additively into a half-resolution target, then composite: glow comes for free from overlap.

## Minimal code
```glsl
// vertex shader; attributes: aSeed (0..1), aRate (loops per second), aTheta0
uniform float uTime, uRMax, uRMin, uK, uDpr, uSize; attribute float aSeed, aRate, aTheta0; varying float vA;
float h(float n){ return fract(n * 0.1031 * fract(n * 0.3711) * 113.1); }
void main(){
  float cyc = uTime * aRate + aSeed, u = fract(cyc), loop = floor(cyc);
  float j = h(aSeed * 977.0 + loop);                       // new spawn per loop
  float r = mix(uRMax, uRMin, u) * (0.85 + 0.3 * j);
  float th = aTheta0 + j * 6.2832 + uK * (1.0 / r - 1.0 / uRMax) + 0.4 * (uRMax - r);
  vec3 p = vec3(cos(th) * r, (j - 0.5) * 0.2 * r, sin(th) * r);
  vA = smoothstep(0.0, 0.1, u) * (1.0 - smoothstep(0.8, 1.0, u));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uDpr * vA / -mv.z;                // scale with DPR and distance
}
```

## Knobs
Rate 0.05–0.5 loops/s, `K` sets the inner spin, arm twist 0.2–1, radii per scene, size 2–8 px at DPR 1. Colour by
`u` (hot at birth, cool at death) or by radius.

## Cost
Very low on the CPU (none per frame) and low on the GPU up to about 100 k points at half resolution on an
integrated GPU; fill rate of large points is the limit, not the vertex count.

## Pitfalls
- `gl_PointSize` not multiplied by DPR makes points half size on DPR 2 screens; also clamp to the GPU's
  `ALIASED_POINT_SIZE_RANGE`.
- Large `uTime` loses float precision inside `fract`: pass time modulo a long period (for example 1000 s).
- No fade at birth and death shows popping; the eye catches it even at 1 % of particles.
- Updating positions on the CPU with `needsUpdate` every frame for thousands of points is the slow alternative.

## How to verify
Frames over 10 s (`frames.mjs`): continuous motion, no popping, inner particles faster than outer ones; check the
point size at DPR 1 and 2.
