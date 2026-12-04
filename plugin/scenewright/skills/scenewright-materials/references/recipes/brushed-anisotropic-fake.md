# Brushed metal on fake normals: squash the normal before reflecting

Read this when: a knob, toggle cap, dial, coin or badge drawn in a 2D shader or as an impostor (normals made up from a
disc or an SDF, no tangents, no `anisotropy` support) should look brushed or turned, with a stretched highlight.
Owner: scenewright-materials. Related: `layered.md` §5 (real anisotropy on meshes), `physical-values.md` (metal F0, brushed
roughness 0.2–0.5), `closeup.md` §3 (sparkle), `noise-patterns.md` §3 (scratch masks).

## When to use
Shader-drawn UI controls, sprites and impostors: linear brushing on a curved fake normal (squash), turned grooves on a
flat cap (tangent from the disc). On a real mesh in Three.js use `MeshPhysicalMaterial.anisotropy` and an
`anisotropyMap` instead (`layered.md` §5).

## Principle and why
- Brushing cuts parallel grooves. Light reflecting off them spreads **across** the grooves, so the highlight becomes a
  streak perpendicular to the brushing direction (a turned knob with circular grooves shows radial streaks).
- A normal that changes slowly along one axis keeps the reflection near the light over a longer stretch of that axis.
  So **scale down the normal's component along the axis where the streak should run, renormalise, then reflect**. Cheap,
  needs no tangent frame, and works on any made-up normal.
- The streak alone looks like glossy plastic: add the grooves themselves as fine 1D noise across the brushing
  direction, modulating brightness and roughness by a few percent.

## Minimal code
```glsl
// Fake sphere cap from a disc: d in -1..1 inside the knob. axis: unit 2D direction the streak should run.
vec3 brushedCap(vec2 d, vec2 axis, vec3 L, vec3 F0, float squash) {
  float r2 = dot(d, d); vec3 n = vec3(d, sqrt(max(1.0 - r2, 0.0)));
  vec2 a = dot(n.xy, axis) * axis, b = n.xy - a;            // split along / across the streak axis
  vec3 nb = normalize(vec3(a * squash + b, n.z));            // squash 0.2-0.4
  vec3 V = vec3(0, 0, 1), R = reflect(-V, nb);
  float spec = pow(max(dot(R, L), 0.0), 60.0);
  float grooves = 0.94 + 0.06 * noise1(dot(d, axis) * 400.0); // grooves run across the streak axis
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - n.z, 5.0);
  return F * (0.25 + spec) * grooves;                         // + an env term if you have one
}
```
Linear brushing: a constant `axis`. **Turned (circular) grooves need a different tool**: on a dome the normal already
varies only radially, so squashing the radial part just flattens the dome. A turned cap is flat; take the groove
tangent free from the disc coordinate and use a two-width lobe (Ward-like) instead:
```glsl
vec2 rd = normalize(d); vec3 T = vec3(-rd.y, rd.x, 0), B = vec3(rd, 0), H = normalize(L + vec3(0, 0, 1));
float x = dot(H, T) / 0.06, y = dot(H, B) / 0.5;            // narrow along the grooves, wide across
float spec = exp(-(x * x + y * y) / sq(max(H.z, 1e-3)));     // radial "bow tie" streak through the centre
```

## Knobs
`squash` 0.2 (long streak) to 0.6 (mild); highlight power 30–120; grooves 3–8 % amplitude. F0 from `physical-values.md`:
stainless `#d6d1cb`, aluminium `#f5f6f6`, chrome `#d3d8da`.

## Cost
Low. A few extra multiplies on whatever shading the disc already does.

## Pitfalls
- Streak along the grooves instead of across them: squash the other component. Check against a photo of brushed steel.
- Squashing the radial component of a dome for turned grooves gives a curved arc, not a radial streak (tested).
- Groove noise at hundreds of cycles per unit aliases at small sizes; fade it by footprint (`closeup.md` §3).
- A hash on large pixel or world coordinates loses float precision and bands; wrap the coordinate (`mod(x, 512.0)`)
  before hashing, and prefer hashes without `sin` on mobile GPUs.
- Pure white F0 for steel: real stainless is grey (`physical-values.md`); only silver and aluminium sit near 0.9.

## How to verify
Rotate the light: the streak swings around the cap and stays perpendicular to the grooves; side by side with the
unsquashed version the brushed one reads as metal, not plastic; zoom out: grooves fade, no shimmer.
