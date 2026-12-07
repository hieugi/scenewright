# Lightning arc between two points (pointer-following, electric)

Read this when: an electric arc, spark gap, Tesla coil, magic bolt or a bolt that follows the pointer is needed in a
shader (2D background or a plane in 3D).
Owner: scenewright-procedural. Related: `recipes/light-beam-laser.md` (glow profiles), `references/lighting-post.md`,
`scenewright-audio` `references/synthesis.md` (crackle sound), `scenewright-lighting` (a short flash light for real illumination).

## When to use
A bolt drawn per pixel from a distance-to-segment field. For a storm sky with lightning that lights clouds, combine
this visible bolt with a brief light pulse; the bolt alone does not light anything.

## Principle and why
- Project the pixel on segment A→B: parameter `h ∈ [0,1]` and perpendicular distance `d`.
- **Jag the path** by adding 1D noise of `h` to `d`, scrolled over time, times an envelope `sin(πh)` so both ends stay
  pinned to A and B. Two octaves read as a crackling bolt; one octave looks like a wobbly rope.
- **Glow** with a sum of rational falloffs, `a/(a + d)` for the broad glow plus `b/(b + d²)` for the hot core: they
  fall slower than an exponential, which is what makes the arc feel bright.
- **Strike rhythm:** gate the bolt on and off with a hashed step of `floor(t·rate)`, and re-seed the noise per strike
  so each flash has a new shape. Constant visibility looks like a static neon.
- Branches: a second, thinner arc from a random `h` on the main arc toward a random point, alive only part of a strike.
- **Light the floor:** 3–5 point sources at `h` = 0.1…0.9 on the arc, colour of the glow, power × the strike gate,
  `P / (d² + ε)`, summed in the receiving surfaces' shader; real lights only for the one or two that matter
  (idea from glsl-studies, Gökay Aydoğan, MIT, `vfx_palette/lib/01_arcane_slash_arc.glsl`, light spill along an effect).

## Minimal code
```glsl
uniform vec2 uA, uB; uniform float uTime; in vec2 vPx; out vec4 o;
float hash(float n){ return fract(n * 0.1031 * fract(n * 0.3183) * 91.7); }
float noise1(float x){ float i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f); return mix(hash(i), hash(i+1.0), f) * 2.0 - 1.0; }
void main(){
  vec2 ab = uB - uA, ap = vPx - uA; float L = length(ab);
  float h = clamp(dot(ap, ab) / (L * L), 0.0, 1.0);
  vec2 nrm = vec2(-ab.y, ab.x) / L;
  float strike = floor(uTime * 9.0), seed = hash(strike) * 100.0;
  float jag = (noise1(h * 18.0 + seed - uTime * 30.0) + 0.5 * noise1(h * 47.0 + seed)) * sin(3.14159 * h);
  float d = abs(dot(ap, nrm) - jag * L * 0.06) + length(ap - ab * h - nrm * dot(ap, nrm)); // off-end distance
  float on = step(0.35, hash(strike + 3.0));
  float glow = 6.0 / (6.0 + d) * 0.4 + 2.0 / (2.0 + d * d);
  glow *= on * smoothstep(400.0, 0.0, d);                  // cut the long tail off-screen
  o = vec4(vec3(0.55, 0.7, 1.0) * glow, 1.0);
}
```

## Knobs
Strike rate 6–14 Hz, on-probability 0.5–0.8, jag amplitude 4–8 % of the length, noise frequencies 12–25 and 35–60
along the arc, glow constants per scene. Hue cool blue-white for electric, saturated for magic.

## Cost
Low: a handful of ALU ops per pixel. Restrict the quad to the bounding box of A, B plus the glow radius when the
arc is small on screen.

## Pitfalls
- Rational glow never reaches zero: without a cutoff it lifts the whole screen and kills contrast.
- The noise must move along `h`, not along screen x, or the jag does not follow the arc when it rotates.
- Too-fast scroll (or a new shape every frame) reads as static noise; one shape per strike reads as lightning.
- `fract(sin(x)·big)` hashes band on mediump GPUs; use an arithmetic hash.
- Pair with sound and a short flash, or the bolt feels weightless (`scenewright-audio` `references/synthesis.md`).

## How to verify
Frames at 50 ms steps (`frames.mjs`): the bolt changes shape between strikes, not between frames; ends stay on A and B;
the screen corners stay dark.
