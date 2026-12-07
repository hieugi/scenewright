# Caustics that match the water: splatting refracted light packets (pool, shallow sea, glass of water)

Read this when: caustics on a pool floor, a shallow sea bed or under a glass must follow the actual waves seen on
the surface (focus at the right depth, moving with the ripples), not a generic scrolling pattern.
Owner: scenewright-procedural. Related: `references/lighting-post.md` §3 (cheap tiling caustic pattern),
`recipes/ripple-water-reflection.md`, `scenewright-lighting` (sun irradiance and shadows on the receiver).
Adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies),
`interfaces/examples/receiver.vert.glsl` and `receiver.frag.glsl` (packet splat, energy per packet, normalised
kernel), simplified here to one refraction through an analytic water surface.

## When to use
The water surface is an analytic height function (sum of waves, ripples) and the receiver is close below it
(0.3–5 m). For deep or open water the cheap pattern of `lighting-post.md` §3 is enough and cheaper.

## Principle and why
- Light arriving at a surface patch is conserved; refraction only moves where it lands. **Launch one packet per
  cell of a grid on the water**, refract the sun ray through the surface normal there, follow it to the floor and
  add its energy into a world-space map. Where waves focus rays, packets pile up: that density *is* the caustic.
- **Energy per packet:** `(1 − Fresnel) · exp(−σ · path)` (Beer, per RGB), times texels per packet
  `(mapRes / grid · margin)²`, splatted with a kernel that integrates to 1. Flat water then gives `(1 − F)·Beer` per
  texel, so the map is a ratio: multiply by the sun's horizontal irradiance and the shadow on the receiver.
- Additive blend (ONE, ONE) into a half-float map (`RGBA16F`, needs `EXT_color_buffer_float`); no readback.
- Focus comes out right by itself: sharp bright lines near the focal depth of the waves, soft blobs deeper.
- Dispersion: give each packet one band (`(ix + 2·iy) % 3`, energy 3 in that channel) with water's index 1.331 /
  1.333 / 1.337 (red / green / blue): coloured fringes at the focus.

## Minimal code
```glsl
// Pass: THREE.Points, grid² vertices with position = (ix, iy, 0), ShaderMaterial glslVersion GLSL3,
// blending Custom One/One, depthTest off, orthographic, into a HalfFloat render target (uMap² texels).
uniform float uTime, uDepth, uSize, uMap, uGrid; uniform vec3 uSun;   // uSun: unit vector towards the sun
out vec3 vE;
vec3 waterNormal(vec2 p, float t);          // the same analytic function the water mesh uses
void main() {
  const float M = 1.25;                     // launch margin: rays shifted in from outside the map
  vec2 p = ((position.xy + 0.5) / uGrid - 0.5) * uSize * M;
  vec3 n = waterNormal(p, uTime), d = refract(-uSun, n, 1.0 / 1.333);
  float F = 0.0204 + 0.9796 * pow(1.0 - max(dot(uSun, n), 0.0), 5.0);
  float len = uDepth / max(-d.y, 1e-3);     // ignore the small wave height against the depth
  vE = (1.0 - F) * exp(-vec3(0.35, 0.06, 0.02) * len) * pow(uMap / uGrid * M, 2.0);
  gl_Position = vec4((p + d.xz * len) / (0.5 * uSize), 0.0, 1.0);
  gl_PointSize = 5.0;
}
// Fragment: (1 − r²)² over a 2.5 px radius integrates to π·2.5²/3, so this weight sums to 1 per packet.
in vec3 vE; out vec4 o;
void main() { vec2 q = 2.0 * gl_PointCoord - 1.0; float w = max(0.0, 1.0 - dot(q, q));
  o = vec4(vE * w * w * 3.0 / (3.14159265 * 6.25), 0.0); }
```
Receiver: `light = sunHorizontal · shadow · texture(uCaustic, worldXZ / uSize + 0.5).rgb`.

## Knobs
Grid 192–384 per side, map 256² (grid ≥ map, or the map turns to speckle), point size 3–7 px (sharper ↔ less noise),
absorption per metre (0.35, 0.06, 0.02) for clear water, more for green lakes; margin 1.1–1.5 with depth.

## Cost
Medium: 256² points of 5×5 px is about 1.6 M blended half-float writes into a small map; not measured on an
integrated GPU here, so time it. Rebuild only when the surface changes, and at 15–30 Hz for slow swell (blend the
last two maps); a still surface needs one bake.

## Pitfalls
- No margin: rays refracted in from outside never arrive and the map edges go dark.
- Few packets per texel give sparkling noise that crawls when the waves move; raise grid or point size.
- A sloped floor needs the landing depth at the landing point: land at mean depth, read the floor height there,
  re-trace once.
- Blending into 8-bit clips the focus lines to flat white; half-float keeps peaks many times the flat value.
- Using a different normal function than the visible water makes the caustics drift away from the waves.

## How to verify
Flat water (amplitude 0): the map is uniform at `(1 − F)·Beer` (read the centre texel). With waves: the map's
average stays close to the flat value (Fresnel changes a little with slope), lines sharpen as depth nears the focal
distance; frames 50 ms apart (`frames.mjs`).
