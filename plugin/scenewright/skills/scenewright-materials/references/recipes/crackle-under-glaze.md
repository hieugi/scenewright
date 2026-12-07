# Crackle and bubbles inside a clear layer: multi-slice parallax

Read this when: crackle glaze (celadon, Guan, raku), crazed resin, an epoxy river table, cracked ice in a cube, lacquer
over gold leaf, labradorite or any clear coat with cracks, bubbles or flakes **inside** it, at several depths.
Owner: scenewright-materials. Related: `closeup.md` §8 (fake depth), `hierarchical-cracks.md` (the crack texture),
`glass-liquid.md` (absorption), `opal-play-of-colour.md` (same loop for Bragg domains).
Source: adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies),
`ceramics/lib/01_crazed_celadon_crackle_glaze.glsl` (5 slices along the refracted ray, slice depths and weights,
front-to-back stain) and `minerals/lib/14_labradorite.glsl` (several depth samples along the refracted ray); only the
slice loop is taken, not their crack generator.

## When to use
A transparent layer 0.5-5 mm thick over a surface, with structure inside it, seen up close and while orbiting. A thin
craze on the surface itself: plain texture is enough.

## Principle and why
- Cracks and bubbles in a thick glaze sit at **different depths**. Seen obliquely, each depth shifts sideways by a
  different amount (parallax) and they slide over each other while the camera moves: a texture on the surface stays
  glued and reads as a decal.
- Bake the structure once (crack mask from `hierCracks`, bubbles as a dot mask) and **sample that same texture at K
  depths along the refracted view ray**. Real geometry or ray-marching is not needed.
- Refraction: `t = refract(−V, N, 1/1.52)`; at depth `z` the ray has moved `z · t_tan / cosT` along the surface, with
  `cosT = max(|dot(t, N)|, 0.26)` (the floor stops grazing angles from shooting samples across the object).
- Slices at `z_k = (k + 0.12)/K · thickness · 1.55`, K = 5, weight `exp(−1.25 · k/K) · 0.48`: deeper is fainter.
  Composite **front to back** (`contrib = (1 − acc) · alpha_k · w_k`): a near crack hides the ones behind it.
- Body colour by absorption over the path `thickness / cosT` (`glass-liquid.md`): thicker pools greener or darker.
- Primary cracks dark (iron-stained), secondary finer and golden; bubbles only in the middle slices, faded by footprint.

## Minimal code
```glsl
// tangent space: T, B, N; uvPerMetre converts the sideways shift to UV
vec3 t = refract(-V, N, 1.0 / 1.52);
float cosT = max(abs(dot(t, N)), 0.26);
vec2 shift = vec2(dot(t, T), dot(t, B)) / cosT * uvPerMetre;
float acc = 0.0; vec3 tint = vec3(0.0);
for (int k = 0; k < 5; k++) {
  float frac = (float(k) + 0.12) / 5.0, z = frac * glazeThickness * 1.55;
  vec4 c = texture(crackMap, vUv + shift * z);           // r: primary, g: secondary, b: bubbles
  float a = clamp(0.95 * c.r + 0.7 * c.g, 0.0, 1.0);
  vec3 col = mix(vec3(0.32, 0.23, 0.13), vec3(0.09, 0.075, 0.06), c.r / max(c.r + c.g, 1e-4));
  float add = (1.0 - acc) * a * exp(-1.25 * frac) * 0.48;
  tint += col * add; acc += add;
}
diffuseColor.rgb = mix(diffuseColor.rgb, tint / max(acc, 1e-4), acc);
```

## Knobs
- K 3 (light profile) to 6; glaze thickness 0.5-3 mm; IOR 1.5 (glaze, resin) or 1.31 (ice).
- Stain strength and colours per piece; bubble size 0.1-0.5 mm; slice weight falloff 1-2.
- Labradorite and opal: same loop, each slice evaluating a domain function instead of a texture.

## Cost
Low: K extra texture samples per pixel on the glazed area; no extra pass.

## Pitfalls
- No `cosT` floor: grazing pixels sample far away and smear.
- Summing slices instead of front-to-back: deep cracks show through near ones, the glaze looks muddy.
- The same texture at the same scale for every slice reads as a repeated echo: add a small per-slice UV offset or
  rotation, or bake two crack generations into separate channels.
- Surface relief stays on the outer layer: the clear coat itself is smooth (cracks in the glaze barely catch the
  reflection), so do not put the slices into the normal.

## How to verify
Orbit slowly at a grazing angle: crack lines at different depths slide relative to each other and to the highlight;
face-on they line up. Compare against a decal version: the slice version should read as "inside".
