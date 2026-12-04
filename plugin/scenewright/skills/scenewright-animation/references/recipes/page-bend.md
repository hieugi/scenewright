# Page bend: two springs drive a length-preserving bend and twist

Read this when: a book page, a card, a ticket, a leaf of paper, a sign or a flap should flex when hovered, dragged or
turned, without running a cloth simulation.
Owner: scenewright-animation. Related: `secondary.md` §1 (springs) and §2 (Verlet cloth when the sheet must fold or collide),
`wave-equation-cloth-card.md` (ripples across a card); paper surface: `scenewright-materials` `references/families-paper.md`.

## When to use
A sheet hinged on one edge whose shape is "bent a bit and twisted a bit". Two numbers describe it, so two damped springs
are the whole simulation. Use Verlet cloth instead when it must crease, drape or hit things.

## Principle and why
- **State = two scalars**: `curl` (total bend angle along the sheet, radians) and `twist` (rotation of the free edge
  about the sheet's long axis). Input sets their targets: drag speed or pointer height for curl, pointer offset from
  the centre line for twist.
- **Bend as a circular arc**, not a height offset: with radius `R = W / curl`, a point at fraction `u` from the hinge goes
  to `(R sin(curl·u), R(1 − cos(curl·u)))`. Arc length stays `u·W`, so the page never stretches, and the free edge swings
  back naturally as it lifts.
- **Twist grows from the hinge**: cross-section angle `φ = twist · u`, rotating the across-sheet offset about the local
  tangent. The hinge stays straight, the corner leads.
- Do it in the **vertex shader** with the analytic tangent and normal: no CPU loop and no `computeVertexNormals` per frame.

## Minimal code
```js
// Semi-implicit Euler spring, fixed substeps (stable at any frame rate).
function springStep(s, target, k, c, dt) { s.v += (k * (target - s.x) - c * s.v) * dt; s.x += s.v * dt; }
// per frame: for (let t = 0; t < dt; t += 1/120) { springStep(curl, curlTarget, 90, 11, 1/120); springStep(twist, ...); }
```
```glsl
uniform float uCurl, uTwist, uW;               // position.x in 0..uW from the hinge, position.y across the sheet
vec3 bendPage(vec3 p, out vec3 nrm) {
  float u = p.x / uW, a = uCurl * u, R = uW / (abs(uCurl) < 1e-4 ? 1e-4 : uCurl); // sign of curl = bend side
  vec3 spine = abs(uCurl) < 1e-4 ? vec3(p.x, 0, 0) : vec3(R * sin(a), 0, R * (1.0 - cos(a)));
  vec3 T = vec3(cos(a), 0, sin(a)), N0 = vec3(-sin(a), 0, cos(a)), B0 = vec3(0, 1, 0);
  float phi = uTwist * u;
  vec3 B = cos(phi) * B0 + sin(phi) * N0;      // across-sheet direction after twist
  nrm = normalize(cross(T, B));
  return spine + B * p.y;
}
```

## Knobs
Stiffness `k` 60–200 (paper snappy, card stiffer); damping `c` near `2√k` for no overshoot, 0.5–0.7 of that for a
flop; curl range ±0.3–1.2 rad; twist ±0.2–0.6 rad. Reduced motion: raise `k` and damp fully rather than disable.

## Cost
Low: two scalar springs on the CPU, a few trig calls per vertex. A 24 × 8 vertex sheet is plenty.

## Pitfalls
- Moving vertices in the shader leaves the shadow and depth passes on the flat mesh; give the mesh a matching
  `customDepthMaterial` / `customDistanceMaterial` (Three.js) or patch both with the same vertex code.
- Integrating with the raw frame `dt` blows up after a tab switch; clamp `dt` and use fixed substeps.
- A height offset `z = f(u)` instead of an arc stretches the page as it bends; the edge visibly grows.
- Stacked pages z-fight when flat; offset each by its thickness.

## How to verify
Frame sheet of a drag: page bends, overshoots slightly (or not, by damping), settles; measure the free-edge arc length
(constant within 1 %); shadow follows the bend.
