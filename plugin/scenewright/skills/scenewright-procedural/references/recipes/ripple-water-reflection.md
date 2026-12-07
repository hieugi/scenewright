# Rippling water with a planar reflection (pond, puddle, reflecting pool)

Read this when: a calm water surface should show circular ripples (rain, a touch, a fish) and reflect the scene, in
a hero shot or a UI panel.
Owner: scenewright-procedural. Related: `references/lighting-post.md` (water surface, render targets),
`scenewright-materials` `references/glass-liquid.md`, `scenewright-lighting` `references/sky-sun.md` (sun glint).

## When to use
Small to medium flat water seen at a grazing angle: ponds, pools, puddles, a CTA panel. Open ocean and waves seen from
above are in `references/gaps.md` §6. Rain (many drops at once, no list): `recipes/rain-rings-stateless.md`; caustics
that follow these ripples on the bottom: `recipes/caustic-photon-splat.md`.

## Principle and why
- **Analytic normals from radial waves:** height `h = Σ aᵢ·cos(kᵢ r − ωᵢ t)·att(r)` around each ripple centre. Take
  the derivative along r analytically and turn it into a normal; no height texture and no finite differences.
- **Break the perfect circle:** perturb `r` with a small noise of the angle. Perfect circles look like a diagram.
- **Capillary term:** one high-frequency component adds sparkle near the camera; fade it out with view distance,
  where it would alias into moire.
- **Planar reflection:** render the scene once from a camera mirrored in the water plane into a half-resolution,
  half-float target; sample it at the screen uv shifted by the normal's xz. A short vertical blur (a few taps) gives
  the elongated streaks real water shows at grazing angles.
- **Fresnel** (Schlick) mixes reflection over the water colour; a narrow Gaussian around the sun's reflected direction
  gives the glint.

## Minimal code
```glsl
uniform sampler2D uRefl; uniform vec2 uCenter[4]; uniform float uStart[4], uTime; uniform vec3 uSunDir, uCam;
in vec3 vWorld; in vec4 vClip; out vec4 o;
vec2 rippleGrad(vec2 p){                                 // d h / d(x,z), summed over active ripples
  vec2 g = vec2(0);
  for (int i = 0; i < 4; i++) {
    float age = uTime - uStart[i]; if (age < 0.0 || age > 6.0) continue;
    vec2 d = p - uCenter[i]; float r = length(d) + 1e-4;
    r += 0.03 * sin(atan(d.y, d.x) * 5.0 + float(i));       // not a perfect circle
    float att = exp(-age * 0.6) / (1.0 + r * r * 0.5);
    float dh = 0.0;
    for (int k = 1; k <= 3; k++) { float kk = 9.0 * float(k); dh += -0.02 / float(k) * kk * sin(kk * r - 6.0 * age * float(k)); }
    g += dh * att * d / r;
  }
  return g;
}
void main(){
  vec2 g = rippleGrad(vWorld.xz); vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 V = normalize(uCam - vWorld);
  vec2 suv = vClip.xy / vClip.w * 0.5 + 0.5; vec3 refl = vec3(0);
  for (int j = 0; j < 5; j++) refl += texture(uRefl, suv + N.xz * 0.04 + vec2(0, (float(j) - 2.0) * 0.004)).rgb;
  float F = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  float glint = exp(-pow(acos(clamp(dot(reflect(-V, N), uSunDir), -1.0, 1.0)) / 0.04, 2.0));
  o = vec4(mix(vec3(0.02, 0.05, 0.06), refl / 5.0, F) + glint * 4.0, 1.0);
}
```

## Knobs
Ripple wave numbers 6–30, amplitudes falling with k, decay 0.4–1 per s, normal-to-uv shift 0.02–0.06, streak taps 3–7,
reflection target at 0.5× resolution, glint width 0.02–0.06 rad. Use `THREE.Reflector`-style mirror cameras when
available; the shading above replaces its default shader.

## Cost
Medium: the reflection is a second render of the scene. Lower its resolution, layers and shadow work first; a governor
that lowers the main pixel ratio under load (with a floor) keeps it smooth.

## Pitfalls
- Floating boats: the water plane runs through their hulls; cut each waterline footprint out (`scene-assembly.md` §8).
- The mirrored camera needs an oblique clip plane at the water, or objects below the surface show in the reflection.
- Resize the reflection target with the canvas and DPR, or it smears.
- Shifting uv by the normal reads outside the target at screen edges: clamp to the border.
- Skip the capillary term at distance, or it shimmers.
- From a camera 10 m or more away thin rings vanish and thick ones read as blobs; keep rings low-contrast and let them
  break the reflections. Never shorten the streaks to tame brightness (the blind judge rejected it in demo 11): cap
  the mirror term (≤ ~0.8) and keep the streak length; a reflection is never brighter than its source.

## How to verify
Shot sequence (`frames.mjs`) after a ripple: rings expand and fade, reflections wobble and streak vertically, no
under-water objects in the reflection, no moire far away (`flicker.mjs` on the far half).
