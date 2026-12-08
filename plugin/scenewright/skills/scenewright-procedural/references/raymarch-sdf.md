# Raymarched solid SDFs: diagnostics, correct marching, measured speed-ups

Read this when: you write, debug or optimise a sphere-traced solid SDF shader (a sculpted object, a displaced surface, a
studio piece, an effect with volumes next to solids), or an optimised SDF shader must prove it still draws the same thing.

Continues `raymarch.md` (same numbering: §1–9 are there; §7 is the A/B procedure this file adds to). Sources: the rules
and numbers marked "(glsl-studies ...)" are adapted from glsl-studies (Gökay Aydoğan, MIT,
https://github.com/gokayfem/glsl-studies), `prompt.md` §1–5 and `sculpt/lib/01_terrace.glsl`, measured there on 39
raymarched studies; the code below is the suite's own.

Contents
10. March diagnostics: count what the marcher did
11. Correct solid marching: normals, steps, shadows, NaN
12. Volumes next to solids, dithering, loops
13. Speed patterns that were measured, and their traps

---

## 10. March diagnostics: count what the marcher did

A picture hides most marching faults until the camera moves. Count them per pixel instead, in five counters
(glsl-studies `prompt.md` §1.2, §4.5):

| Counter | The ray... | Looks like |
|---|---|---|
| `nonFiniteDist` | got a NaN or Inf distance at some step | black or white specks, holes that move |
| `exhaustedNear` | used all its steps while still close to a surface (`d` < ~10 × hit epsilon) | speckled silhouettes, grazing rims |
| `exhaustedHole` | used all its steps far from any surface, before `tMax` | a hole where background or a hit belongs |
| `overshoot` | stepped inside the solid (`d` < −hit epsilon after a step) | rings, shimmering bands, missing thin parts |
| `nonFiniteShade` | ended with a NaN or Inf colour (normal of a zero vector, `pow` of a negative, 0/0) | black pixels on lit surfaces |

**Expose them as a diagnostic view**, `?diag=march` (`scenewright-director` `references/conventions.md` §1): the shader
writes one bit per counter, the page reads the target back and reports `__check().info.march = { view, nonFiniteDist,
exhaustedNear, ... }` (pixel counts). Render the diagnostic into its own RGBA8 target **without tone mapping or
colour-space conversion**, or the bits are bent.

```glsl
bool bad(float x) { return !(abs(x) < 1e30); }   // NaN fails every comparison; isnan() may be folded away
// int f, bits in table order: 1 nonFiniteDist, 2 exhaustedNear, 4 exhaustedHole, 8 overshoot, 16 nonFiniteShade
// in the march loop: if (bad(d)) f |= 1; if (d < -eps) f |= 8; after it, set 2 or 4 when the steps ran out
if (uDiag == 1) { if (any(bvec3(bad(col.r), bad(col.g), bad(col.b)))) f |= 16; fragColor = vec4(float(f) / 255., 0., 0., 1.); return; }
```
```js
const px = new Uint8Array(w * h * 4); renderer.readRenderTargetPixels(diagTarget, 0, 0, w, h, px);
const names = ['nonFiniteDist', 'exhaustedNear', 'exhaustedHole', 'overshoot', 'nonFiniteShade'], march = { view };
names.forEach((n, i) => { march[n] = 0; for (let j = 0; j < px.length; j += 4) if (px[j] >> i & 1) march[n]++; });
```

Prove each counter can fire before trusting a zero: a debug uniform that forces one NaN (divide by a uniform 0) or a
step factor of 2 must raise its count.

**Views to count:** hero, grazing (camera nearly tangent to the main surface), close-up (minimum orbit distance), and every
knob at zero and at its maximum (displacement 0 and max, density 0, a feature off). Grazing views and extreme knobs are
where the counters move.

**Rules:**
- A new shader: `nonFiniteDist`, `overshoot`, `nonFiniteShade` at 0 in every view; `exhausted*` small and explained.
- **An optimised shader must reproduce the baseline counts exactly** in every view, on top of pixel parity
  (`scenewright-director` `references/verify.md` §5). Three more `exhaustedNear` pixels are a changed silhouette, even
  when PSNR looks fine.
- *Why:* a terrace study whose step scale was chosen by eye overshot on ~4,000 pixels at steep crests; a bound derived
  per zone (gentle slope inside a tread, steep only near the walls) removed the overshoot and let the march take larger
  steps on flat ground (glsl-studies `sculpt/lib/01_terrace.glsl`, header).

## 11. Correct solid marching: normals, steps, shadows, NaN

**Normals: four-tap tetrahedral, unit-sign weights** (technique by Inigo Quilez, "Normals for an SDF",
iquilezles.org; written here from the description). Sample the field at `p + k·e` for the four vertices `k` of a
tetrahedron with components ±1 and sum `k · map(p + k·e)`, then `normalize`. Do not multiply the weights by `e` again:
the sum then scales with `e²`, which underflows to a zero vector at small `e` (mediump, far objects) and `normalize`
returns NaN (glsl-studies `prompt.md` §H2). Choose `e` from the object scale or the pixel footprint (`e ≈ 1e-3 · size`,
or proportional to `t`), not a fixed tiny constant: the error of `length` and `sin` (about 1e-4 relative under software
rendering) must stay small against `e`.

**Exact, bound or approximate: label every distance function** (shader-skills, Gökay Aydoğan, MIT,
https://github.com/gokayfem/shader-skills, `AGENTS.md`). *Exact*: the true distance (sphere, box, round cone).
*Bound*: never more than the true distance, so a step of `d` cannot pass the surface (union, intersection, smooth union,
a deformation divided by its Lipschitz constant). *Approximate*: neither (displacement, an uncorrected twist or bend).
The march must treat each kind differently, and a label written next to the function stops a later edit from marching
an approximate field at full step. A deformation's constant is the largest stretch of its Jacobian: a twist of `k`
radians per unit at radius `r` has `L = (kr + sqrt(k²r² + 4)) / 2` (not `sqrt(1 + k²r²)`, which is smaller); divide by
`L` at the largest radius the object reaches and put a bounding cylinder around it, or the whole scene marches at
`1/L` speed. **Check the property, not the picture:** `templates/sdf-props.glsl` runs with `scenewright-director`
`scripts/glsl-check.mjs` and tests projection onto the surface for an exact SDF (`p − d·∇d` lands at `d ≈ 0`), signs
for points built inside and outside a twisted box, `|d(a) − d(b)| ≤ |a − b|` for the corrected twist, and the band of
a smooth union, each with a control that must fail (removing the `1/L` makes the Lipschitz group fail). Swap in your
own block and keep the property. *Why:* an uncorrected twist looks right from most angles and leaves holes only at
grazing views, which a review screenshot rarely hits; the property check fails at once.
Combinators keep a bound only under conditions: `min` and `max` always do, but the rounded intersection
`length(max(vec2(a, b), 0)) + min(max(a, b), 0) − r` is a bound only where the gradients of `a` and `b` are orthogonal.
Next to a twist (or any field whose gradient tilts) it can grow up to √2 times faster than the distance: divide the
outer `length` term by √2 or label it approximate. **Run the Lipschitz pair test on the whole field** (the `map` the
march uses), again after every shape change, not only on each block. *Why:* in a twisted-spire demo the march counters
(§10) stayed at 0 and every image looked right, while the whole-field test failed on 2.5 % of the pairs, all at the
rounded edges of bands that followed the twist.

**Steps and hits** (glsl-studies `prompt.md` §H3):
- Hit when `d < ε·t` (or a fixed ε for a small studio object). If the step is clamped,
  `t += clamp(d·k, minStep, maxStep)`, keep **`minStep < 0.5 × hit epsilon`**: a larger minimum slices curved surfaces
  into concentric depth rings.
- Step factor `k`: 1.0 for a true distance; 0.6–0.8 for mild displacement (`raymarch.md` §9); **0.30–0.55 for strongly
  displaced or non-Lipschitz fields**, or better, divide by a bound on the field's slope per region (§10 *Why*).
- **On overshoot** (`d < 0` after a step), bisect 4–5 times between the previous `t` and this one instead of accepting the
  inside point.
- Out of steps is not a hit (`raymarch.md` §9); classify the floor with a margin (`p.y <= floorH + 1e-3`), not by exact
  equality of two distances.
- **Thin features** (ribbons, wires, arcs, shells): shorten the step only inside their bound, not the global step count.

**Soft shadows** (glsl-studies `prompt.md` §H4): march toward the light over the **hero SDF only** (not the floor plane),
start at `p + N·bias` (bias ~1–2 % of the object size), `tMin` about twice the bias, `t += max(h, minStep)`, and take
`res = min(res, k·h/t)`. The "improved" variant that triangulates with the previous step's `h` bands into alternating
zebra stripes on scaled or non-unit fields; use it only on a true distance, and check it on clay (`scenewright-lighting`
`references/verify.md` §2).

**A marched object inside a mesh scene lights itself with the scene's own terms**: the same hemisphere or environment
irradiance the meshes get (three.js: `mix(ground, sky, 0.5 + 0.5·n.y)` times albedo/π), the same local-light function,
the same fog, and no fill of its own keyed to anything else (lamps on, a dark zenith). Check it in clay: a shaded patch
of the marched object against a shaded mesh of the same albedo in the same frame, at every stop of a time or weather
slider; they should agree within about 20 % and change in the same order (`scenewright-lighting` `references/verify.md`
§2). *Why:* a raymarched spire collected fixes over several review rounds (a night fill tied to the lamps, its own lamp
formula, a darker foot) until its shaded wall was brighter at night than at sunset while the stone plinth beside it, a
mesh, dimmed correctly; critics on stills never saw it, the user saw it at once on the slider.

**NaN sources in GLSL ES** (glsl-studies `prompt.md` §H1): `pow(x, y)` is undefined for `x < 0`, even for `y = 2`;
square by multiplication (`float d = e; d * d`) and write `pow(max(x, 1e-6), y)` for other exponents. `sqrt` and
`log` of negatives, `normalize` of a zero vector, `acos` outside [−1, 1], and reversed `smoothstep` edges are the others.
The compiler warns only when the arguments are constants; software rendering may still draw a plausible pixel where a
GPU draws black (`scenewright-lighting` `references/verify.md` §3), so count `nonFiniteShade` (§10).

## 12. Volumes next to solids, dithering, loops

- **Bound the interval first** (glsl-studies `prompt.md` §G1): intersect the ray with the volume's sphere, box or cone
  to get `[tNear, tFar]`, then clamp **`tFar = min(tFar, tSolidHit)`** so fog or fire never marches behind an opaque
  object and never bleeds over it.
- Stop at transmittance < 0.02; 48–64 steps per ray is a usual real-time budget (glsl-studies §G2). **Fade density to
  zero near the bound** (a smoothstep over the last ~10 % of the bound) so the volume never shows a straight clip line.
- **No coarse screen-space dither on stills or without temporal smoothing** (glsl-studies §G3): a checkerboard or
  noise offset of a whole large step prints as halftone stipple on flame edges, smoke rims and close-ups. March at
  midpoints with steps that grow with distance (`dt = base + scale·t`), or jitter by less than ~0.35·`dt`. With a
  temporal filter, full in-step jitter is fine (`raymarch.md` §4).
- **Thin bright features** (lightning, shock shells, energy ribbons): finer steps inside them only (§11).
- **Particles in grid cells** (sparks, stars): keep each inside its cell margin, or evaluate the 2×2 / 3×3 neighbour
  cells, or a glow is cut by a straight cell edge (glsl-studies §H6).
- **Seamless loops** (glsl-studies §H7): `phase = fract(time / period)` and only integer harmonics,
  `sin(n · TAU · phase)`. Noise driven by time must loop too: move its sample point around a circle
  (`p + r·vec2(cos, sin)(TAU·phase)`), never `p + time`. Check with the first and last frame of the loop side by side.

## 13. Speed patterns that were measured, and their traps

Measured by the source on one GPU with WebGL2 (glsl-studies `prompt.md` §2–3); the ratios are the transferable part,
re-measure on the target. Keep a change only when it is a repeatable win under the director timing protocol
(`scenewright-director` `references/verify.md` §5) **and** the parity and counters hold (§10).

| Pattern | Measured | Why it works |
|---|---|---|
| **No large local arrays** (`vec3 S[81]`): keep the top few candidates in scalars, recompute neighbour sites when needed | 2.01× (2,093 → 1,043 ms) on a fracture SDF | arrays spill from registers to slow scratch memory; recomputing a hash is cheaper |
| **Distance-only path** for marching, shadows and normals; tangents, IDs, `atan`, masks only for the hit (a `mode` flag) | 1.17× on a fibre pass | the field runs tens to hundreds of times per pixel; attributes are needed once |
| **Exact conservative lower bound before an expensive candidate** (a Bézier solver, the outer Voronoi shell, a nested branch): skip when the bound cannot beat the best distance plus the blend radius | 1.06–1.37× (curve tail), 1.23× (Voronoi outer shell after the inner one) | most candidates are far; the bound is a few ALU ops |
| **Cache setup that does not depend on `p`** (an anchor, a spline end) across the steps of one pixel | per-step cost drops | every step, normal tap and shadow sample recomputed it |
| **Centre-first neighbour order** (0, then −1, +1) and **early exit** of iterative solvers (`abs(r) < 1e-6`); skip branches whose amplitude is 0 | small, consistent | the best distance tightens first, so later candidates prune more |

**Traps** (each caused a visible defect there; glsl-studies `prompt.md` §3):
- Keep runner-up distances intact: bevels, gaps and continuity need the second and third nearest; folding them into
  the early-exit bound produced `maxDiff = 219`.
- Loop indices that identify a neighbour advance on every path (never inside an `if`, never skipped by `continue`).
- A skipped branch still sets every output used later to a geometrically valid default.
- `length(v) > thr` equals `dot(v, v) > thr * thr` only when `thr > 0`: write `thr > 0. && dot(v, v) > thr * thr`.
- Skip `smin(a, b, k)` (Inigo Quilez's smooth minimum) only when `b >= a + k`; a tighter skip creases the fillet.
- Speculative rewrites of already-fast math (`exp`/`pow` in shading lobes) were neutral or slower and drifted the image
  (PSNR 38–50 dB): revert anything that is not a measured win.
