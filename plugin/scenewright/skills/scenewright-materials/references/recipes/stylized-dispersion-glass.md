# Stylized dispersion glass: screen-space refraction with split colour

Read this when: many small glass pieces (beads, crystals, floating particles, glass UI chips, a dock of glass icons) must
bend and split the background into colour fringes cheaply, in a stylized scene or a UI.
Owner: scenewright-materials. Related: `glass-liquid.md` (realistic glass: use `MeshPhysicalMaterial` transmission, do not
hand-roll rays), `physical-values.md` (IOR 1.5, F0 0.04), `layered.md` §6.

## When to use
Stylized looks, dozens to thousands of pieces, or a UI over a rendered backdrop. **Not** for a hero glass, bottle or
window in a realistic scene: there `glass-liquid.md` §2 applies and wins on absorption, thickness and reflections.

## Principle and why
- Render everything behind the glass into a render target first. Each glass fragment then reads that target at its own
  screen position, offset by the refracted view ray: `uv + refract(I, N, 1/ior).xy · thickness`.
- **Dispersion = three reads**: red with a lower IOR, blue with a higher one. Fringes appear exactly where the normal
  turns fast (the rim), which is where real dispersion shows.
- Add what makes the eye say "glass": a Fresnel rim (Schlick, F0 0.04), one or two sharp specular lobes, and a faint
  body tint. Far pieces fade toward the background (haze), so depth reads without real thickness.

## Minimal code
```glsl
uniform sampler2D uBack; uniform vec2 uRes; uniform float uIor, uSpread, uThick; uniform vec3 uTint;
vec3 glass(vec3 N, vec3 V /* view dir, toward eye */, vec3 L) {
  vec2 uv = gl_FragCoord.xy / uRes; vec3 I = -V;
  vec3 c;
  c.r = texture(uBack, uv + refract(I, N, 1.0 / (uIor - uSpread)).xy * uThick).r;
  c.g = texture(uBack, uv + refract(I, N, 1.0 / uIor).xy * uThick).g;
  c.b = texture(uBack, uv + refract(I, N, 1.0 / (uIor + uSpread)).xy * uThick).b;
  float F = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  float spec = pow(max(dot(reflect(-L, N), V), 0.0), 120.0);
  return mix(c * uTint, vec3(1.0), F * 0.6) + spec;
}
```

## Knobs
`uIor` 1.4–1.6; `uSpread` 0.01–0.04 (more is "prism", less is "clear"); `uThick` scales with the piece's size on screen
(about its radius in UV units, 0.01–0.06); body tint within a few % of white for clear glass.

## Cost
Low: three texture reads and a little math per glass pixel, plus one extra scene pass into the target (half resolution
is usually enough for the background).

## Pitfalls
- **A dark or black backdrop makes each piece read as a hole**: there is nothing bright to bend. Keep light areas or a
  gradient behind the glass, or raise the rim and body tint so the piece holds its own value.
- The glass must not be in the target it reads (feedback loop); draw it after the background pass.
- Offsets near the screen edge read outside the target; clamp UVs or mirror.
- Thickness fixed in UV units makes tiny far pieces bend as much as near ones; scale it with projected size.
- No absorption or real thickness: a thick block looks hollow. Use the realistic path for chunky glass.

## How to verify
Same frame over a bright and a dark backdrop (the dark one must not show holes); zoom on a rim: red outside, blue inside
or the reverse, consistent across pieces; orbit: fringes follow the rims, not the screen.
