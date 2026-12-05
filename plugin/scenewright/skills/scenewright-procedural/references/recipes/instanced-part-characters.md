# Characters from instanced parts: hundreds of units, a few draw calls, shatter for free

Read this when: a game needs many small stylised units on screen (monsters on a road, soldiers, skeletons, a crowd of
toys) that each walk, swing and die, and skinned meshes would cost too many draw calls or too much CPU.
Owner: scenewright-procedural. Related: `characters.md` §7 and `scenewright-animation` `runtime.md` §9 (skinned crowds), `geometry.md`.
Source: an isometric tower-defense case study.

## When to use
Blocky or low-poly units whose body is a few rigid parts (pelvis, torso, head, upper and lower limbs, a weapon).
Not for soft bodies or close-up faces: use skinned crowds for those.

## Principle and why
- **One InstancedMesh per part kind, shared by every unit of a style:** "skeleton torso" is one mesh with capacity
  for all skeletons. A frame resets each batch's counter, every unit appends its parts, and the batch uploads only
  `count` matrices. A whole army is about 7 draw calls per style.
- **Pose = a chain of matrices:** each part's matrix is parent × local (translate, rotate, scale), computed from the
  unit's walk phase and action. No skeleton, no skin weights, no clip files.
- **Per-instance tint and flash:** an instance colour for biome or rank variants and a float attribute for the hit
  flash, mixed toward white in the shader.
- **Shatter by capturing the pose:** to break a unit apart, run its usual pose function once with a capture hook that
  turns every part matrix into a debris piece with its own velocity and spin. Death needs no extra model.
- **Shadows only where they read:** torso and head cast shadows; thin limbs skip them (cheaper, and invisible anyway).

## Minimal code
```js
class PartBatch {
  constructor(geo, mat, cap, { shadow = true } = {}) {
    this.m = new THREE.InstancedMesh(geo, mat, cap); this.cap = cap; this.n = 0;
    this.m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.m.castShadow = shadow; this.m.frustumCulled = false;
    this.flash = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1); geo.setAttribute('aFlash', this.flash);
  }
  put(mat4, flash = 0) {
    if (CAPTURE) return CAPTURE(this, mat4);           // shatter hook
    if (this.n >= this.cap) return;
    mat4.toArray(this.m.instanceMatrix.array, this.n * 16); this.flash.array[this.n++] = flash;
  }
  end() {
    this.m.count = this.n;
    for (const a of [this.m.instanceMatrix, this.flash]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true; }
  }
}
let CAPTURE = null;
function poseSkeleton(K, u, M) {                         // K: kit of batches, u: unit, M: scratch matrices
  const sw = Math.sin(u.phase) * 0.6;
  xf(M[0], null, u.x, u.y + 0.55 + Math.abs(Math.cos(u.phase)) * 0.03, u.z, 0, u.yaw, 0); K.pelvis.put(M[0], u.flash);
  xf(M[1], M[0], 0, 0.05, 0, 0.05, 0, 0); K.torso.put(M[1], u.flash);
  xf(M[2], M[1], 0, 0.45, 0, 0, 0, 0); K.head.put(M[2], u.flash);
  for (const s of [-1, 1]) {
    xf(M[3], M[0], s * 0.09, -0.02, 0, s * sw, 0, 0); K.uLeg.put(M[3]);
    xf(M[4], M[3], 0, -0.27, 0, Math.max(0, -s * sw) * 0.8, 0, 0); K.lLeg.put(M[4]);
  }
}
function shatter(pose, u) {
  CAPTURE = (batch, m) => debris.push({ batch, m: m.clone(), v: randomKick(), spin: randomSpin(), life: 4 });
  try { pose(u); } finally { CAPTURE = null; }
}
// per frame: batches.forEach(b => b.n = 0); units.forEach(u => poseSkeleton(K, u, M)); debris.forEach(drawDebris); batches.forEach(b => b.end());
```
`xf(out, parent, px, py, pz, rx, ry, rz)` composes a local matrix and multiplies it by the parent.

## Knobs
Capacity per batch = max units × parts of that kind per unit; walk phase speed from ground speed (stride match); hit
flash 0.15–0.2 s; debris life 3–5 s, bounce on the ground height, fade by shrinking the scale to 0.

## Cost
Low for hundreds of units: draw calls scale with part kinds, not units; CPU cost is a handful of matrix multiplies per
unit. Upload only the used range (`addUpdateRange`).

## Pitfalls
- Forgetting `end()` (count and update range) leaves last frame's instances on screen.
- Capacity overflow drops parts silently: size from the worst wave, assert in debug builds.
- Debris must keep the batch it came from, or pieces change shape when they are drawn.
- A pose function with side effects (sounds, spawning) fires again during capture: keep pose pure.

## How to verify
`renderer.info.render.calls` stays flat when the unit count doubles. Kill a unit: its pieces start exactly where its
parts were (no pop), then scatter. Run 300 units on the laptop profile and read the frame time on the HUD.
