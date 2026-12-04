# Fur, moss or grass that parts under the pointer

Read this when: instanced strands (fur, moss, grass, a carpet, a hairy creature) should bend away from the pointer or
a moving object and spring back, on a curved surface.
Owner: scenewright-procedural. Related: `references/geometry.md` §4 (area-weighted scattering), `references/vegetation.md`
§5 (layered motion), `scenewright-materials` `references/recipes/moss-on-limbs.md`.

## When to use
A hero surface the user touches or hovers: a mossy branch, a fur badge, a lawn under a walking character. Needs
instanced strands already placed on the surface with their root normal and length.

## Principle and why
- **Scatter by area on the displaced surface:** a CDF over triangle areas (times any coverage weight), binary search,
  barycentric sample; take the root normal from the displaced mesh so strands follow every bump.
- **Push along the surface, press into it:** with `toB = root − pointer`, the push direction is its part tangent to the
  surface, `toB − n·(n·toB)`; the press is along `−n`. Bending the tip only along the tangent keeps strands out of the
  surface; pushing in world space drives them through it.
- **Scale both by strand length:** long strands part visibly, short moss only ruffles. A fixed offset makes short
  strands jump and long ones barely move.
- **Smooth the pointer** with `1 − k^dt` and keep a fading trail, so strands spring back after the pointer leaves.
- A few percent of strands much longer than the rest break the flat top of the carpet and catch rim light.

## Minimal code
```glsl
// vertex shader per strand vertex; aRoot, aNormal, aLen instanced; position.y in [0,1] along the strand
uniform vec3 uPointer; uniform float uRadius, uPush, uPress, uTime;
vec3 strandPos(){
  vec3 n = normalize(aNormal), toB = aRoot - uPointer;
  float fall = smoothstep(uRadius, 0.0, length(toB));
  vec3 tang = toB - n * dot(n, toB); tang = dot(tang, tang) > 1e-8 ? normalize(tang) : vec3(0);
  float s = position.y, tip = s * s;                       // bend grows towards the tip
  vec3 wind = vec3(sin(uTime * 1.7 + aRoot.x * 3.0), 0.0, cos(uTime * 1.3 + aRoot.z * 2.0)) * 0.08;
  vec3 offset = (tang * uPush * fall + wind) * aLen * tip - n * uPress * fall * aLen * tip;
  return aRoot + n * s * aLen + offset;
}
```
```js
// pointer smoothing: frame-rate independent
const k = 0.001; pointer.lerp(target, 1 - Math.pow(k, dt));
```

## Knobs
Radius 2–6 strand lengths, push 0.5–1.2, press 0.2–0.5, extra-long share 3–8 % at 1.4–2× length, strand counts by
profile (light: tens of thousands; showcase: a few hundred thousand).

## Cost
Medium to high: vertex count dominates. On an integrated GPU keep strands to tens of thousands near the camera and use
a coarser far set; cards beyond that.

## Pitfalls
- Raycasting a dense displaced mesh for the pointer each move is slow: raycast a low-poly proxy.
- The tangent is undefined right under the pointer (`toB ∥ n`): guard the normalise, as above.
- Root normals from the undisplaced base mesh make strands lean out of bumps.
- Pointer smoothing with a fixed factor per frame changes feel between 60 and 120 Hz.

## How to verify
Frames while the pointer sweeps (`frames.mjs` with a scripted pointer): a parted lane follows the pointer and closes
behind it, no strands inside the surface (clay render from the side), short and long strands move in proportion.
