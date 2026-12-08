# Materials that hold up close

Read this when: the camera gets close to a surface, highlights sparkle when zooming, a periodic pattern shows moire, hairline scratches or cracks flicker, or windows need rooms behind them.

Contents
1. When it is needed
2. Unlimited zoom detail: baked base + shader detail layer
3. Stopping highlight sparkle when zooming out or orbiting
4. Small objects are real geometry; contacts have reasons
5. View-dependent effects
6. Verification
7. Periodic patterns at every distance: analytic box filter
8. Fake depth behind glass: interior mapping
9. Bump without UVs or tangents: the surface gradient
10. Hashes that hold on every GPU
11. Recipes for close-up surfaces
12. Thin lines below a pixel: keep their energy

---

## 1. When it is needed

With a small framing and a user-controlled camera (studio, product display, a creature perched in frame, procedural
`vegetation.md` §6), viewers zoom into every detail. These techniques have been through one human-graded round, the
pizza-studio demo: both versions "passable but not yet usable", the with-skill food materials slightly ahead.

## 2. Baked base + shader detail layer

- **Baked base** (`bake-and-shade.md` §2): colour, large shape, AO, at a limited resolution (say 1024²) that blurs or
  blocks very close up.
- **Shader detail layer** (`bake-and-shade.md` §4): small noise in **the object's real coordinates** (local position ×
  metres, not UV) added to normal and roughness, sometimes albedo (±3-5 %). No resolution limit.
- **Switch on by pixel footprint, not distance:** `k = 1 − smoothstep(0.5, 2.0, fwidth(p_local) × frequency)`; octaves under
  about half a pixel fade out, so there is no far flicker and no wasted work.
- **Real scale** (`approach.md` §3): tomato skin pores ~0.1 mm, cheese bubbles 0.5-3 mm, knife marks 0.2-0.5 mm wide,
  linen threads 0.3 mm. Mesh displacement detail also rises near the camera (procedural `camera.md` §8).
- **Do not derive bump from `dFdx`/`dFdy` of a bilinear texture up close.** Once a texel spans several pixels, the
  derivative is a per-texel staircase and the surface looks like a pixel mosaic. Take the normal from the smooth
  analytic detail layer, or drop texture bump once a texel exceeds about 1 px. *Why:* the critic called bark and ground
  "pixel mosaic" in the realistic forest-flight test scene.

## 3. Stopping highlight sparkle

Fine normal detail with low roughness sparkles (specular aliasing) when zooming out or orbiting, and viewers notice it
more than any static fault (procedural `SKILL.md`: "temporal stability matters more than detail"). Cures, cheapest first:
- **Roughness from normal variance:** detail lost to filtering must become roughness. At bake time, per-mip roughness
  from the average normal length (Toksvig, 2004), or simply rougher high mips. With a shader detail layer, fade it by `k`
  (§2) and use `roughness = mix(r, max(r, r_detail_avg), 1 - k)`.
- **Minimum roughness** 0.08-0.12 on small objects with complex normals (not glass or liquids).
- **Specular AA on the perturbed normal.** Three.js r170's `geometryRoughness` uses the **unperturbed** geometric
  normal, so it does nothing for normal maps or procedural normals. Do it yourself (Kaplanyan 2016; Tokuyoshi & Kaplanyan
  2019; same idea as Filament's `specularAntiAliasing`):
  ```glsl
  // insert right after #include <normal_fragment_maps> (onBeforeCompile): `normal` already includes the normal map /
  // detail, and `roughnessFactor` is computed and only used later in <lights_physical_fragment>
  vec3 dndu = dFdx(normal), dndv = dFdy(normal);
  float variance = 0.25 * (dot(dndu, dndu) + dot(dndv, dndv));
  float kernel = min(2.0 * variance, 0.18);                       // 0.18: clamp threshold
  float a2 = clamp(pow(roughnessFactor, 4.0) + kernel, 0.0, 1.0); // α = r², α² = r⁴
  roughnessFactor = sqrt(sqrt(a2));
  ```
  For fine detail at low roughness (glaze, fruit skin, scratched metal).
- Check with `scenewright-director` `scripts/flicker.mjs` on the lookdev turntable sequence.

## 4. Small objects are real geometry; contacts have reasons

- Toppings, seeds, drops, crumbs are **separate geometry** (instancing), not painted on; shape belongs to
  `scenewright-procedural` (`geometry.md`, `scene-assembly.md`) or `scenewright-models`.
- Material side: the base (cheese, sauce) **rises around the foot** of small objects and partly covers them so they sink
  in; contacts get baked **AO and a contact shadow** (a soft dark footprint) or they look stuck on (large objects on a
  table: `scenewright-lighting` `bakeContactShadow`); the base is **wetter or glossier** next to the object when there is a reason
  (oil from a sausage, juice from a tomato).
- Shapes have physical reasons (curled charred sausage with oil in the cup, wilted basil, cheese blisters browned at the
  highest points): `families-organic.md`.

## 5. View-dependent effects

Static scenes still change with the view, and that is what feels real when orbiting: highlights sliding over a tomato,
oil flashing, Fresnel rims, cloth sheen, parallax between topping layers. So:
- accumulate (`scenewright-lighting` `Accumulator`) only while the camera is still; while orbiting the material must still be
  right at lower quality;
- use **parallax occlusion mapping** (8-16 steps, near only) for shallow depth (recessed mortar, bark) when not
  displacing;
- right from only one angle is not right; check with the turntable sequence.

## 6. Verification

In the lookdev room (`lookdev.md`): **4 zoom levels** (whole, half, a detail, the surface) under all 3 rigs, plus an
8-frame **turntable sequence**. Ask the critic (images only, plus a reference photo if any): does detail hold at the
closest zoom (blur, blocks, texels)? any sparkle while turning? do small objects sink in with a contact shadow? does each
material show its own gloss?

## 7. Periodic patterns at every distance: analytic box filter

Window grids, brick courses, planks, stripes and tiles drawn with `fract()` alias into moire and pop as the camera moves
away. Fading octaves (§2) doesn't help a single hard-edged pattern; filter it exactly instead.

- The average of a pulse train (1 where `fract(x) < duty`) over the pixel footprint `w = fwidth(x)` has a closed form:
  `(I(x + w/2) − I(x − w/2)) / w` with `I(x) = floor(x)·duty + min(fract(x), duty)` (`scenewright-lighting`
  `templates/stylized-look.js` `periodicBox`, `PERIODIC_BOX_GLSL`). 2D grids multiply one per axis.
- Sharp edges up close, the exact duty-cycle average far away, never a flicker in between; cheaper than supersampling.
- Use the same footprint to **switch detail to its average**: a lit window under ~1.5 px takes the floor's expected
  emission (`subpixelFade`), a brick under a pixel takes the wall's mean colour.
*Why:* in a browser city game case study the facade shader resolves window rows and piers at any distance this way;
the far city averages to the right brightness instead of shimmering.

## 8. Fake depth behind glass: interior mapping

Flat glass with a painted room reads as a sticker once the camera moves; real rooms are too expensive. **Interior
mapping** ray-traces a box room inside the shader, without geometry or UVs (Van Dongen 2008).

- In world (or object) space, split the facade into room cells (floor height × bay width × room depth). Per pixel,
  intersect the view ray with the cell's back wall, side walls, floor and ceiling (three plane tests, take the nearest).
- Shade each face in code: back wall from a small atlas of room types drawn on canvas (`bake-and-shade.md` §5), side
  walls darker, floor and ceiling with soft light panels that fade with depth; add per-room hashed curtains or blinds
  at a random height in front.
- Window glass on top: Fresnel reflection of the sky env, small per-panel normal tilt so the reflection breaks up
  (texel-scale noise reads as frosted glass instead).
- Lit or dark per room from the same hash as the night lighting (`scenewright-lighting` `references/rigs-night.md` §5b), so a lit room
  shows its interior and a dark one mostly reflection.
- Works on instanced meshes; one material for all buildings. Cost: one extra branchy fragment path on window pixels;
  light profile OK when windows cover a modest share of the screen, otherwise only within a few hundred metres.
*Why:* the browser city game case study uses it on every building; parallax inside windows is the cheapest strong
"real city" cue, and a code-drawn atlas keeps it within the code-only rule (`approach.md` §1).

**The same trick inside a clear layer.** Cracks, bubbles or flakes inside a thick glaze, resin or stone sit at several
depths; a texture on the surface reads as a decal. Sample one baked texture at 3-6 depths along the refracted view ray
(sideways shift `depth · t_tan / cosT`, `cosT` floored at ~0.26) and composite front to back, deeper fainter:
`recipes/crackle-under-glaze.md` (from glsl-studies, Gökay Aydoğan, MIT, `ceramics/lib/01_crazed_celadon_crackle_glaze.glsl`).

## 9. Bump without UVs or tangents: the surface gradient

Procedural surfaces in world or object space (bark, stone, plaster on a generated mesh) often have no usable UVs or
tangents. Perturb the normal from the screen-space derivatives of position and height instead (the surface-gradient
method):

```glsl
vec3 bumpNormal(vec3 p, vec3 n, float h) {     // p: view or world position, h: height at this pixel
  vec3 dpx = dFdx(p), dpy = dFdy(p);
  float dhx = dFdx(h), dhy = dFdy(h);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
  return normalize(abs(det) * n - grad);
}
```
- Works on any mesh, any mapping, mirrored or not; one height evaluation per pixel.
- The derivatives are per 2×2 pixel block, so the bump is as sharp as the pixel grid, not finer: give `h` an analytic
  detail layer that fades by pixel footprint (§2), and don't feed it a magnified texture (§2, the warning above).
- Anisotropic domains give bark and wood their direction: evaluate the height at `(u·7, v·0.6)`-style stretched
  coordinates along the growth axis, warp it, then use a ridged profile for furrows.

## 10. Hashes that hold on every GPU

- **Avoid `fract(sin(x)·43758.5)`.** On mediump or some mobile and integrated GPUs, `sin` of large arguments loses
  precision: the noise turns into visible stripes or blocks. Use an integer or multiply-and-fract hash without `sin`
  (for example the PCG or `fract(p·vec3(.1031, .1030, .0973))` family, mixed with dot products).
- **Grain from pixel position:** hash `mod(gl_FragCoord.xy, 512.0)` rather than the raw coordinate, so large screens and
  long-running time offsets don't exceed float precision and band.
- Time in hashes: wrap it (`mod(t, 1000.0)`), or a page left open for hours drifts into banding.

## 11. Recipes for close-up surfaces

Brushed-metal streaks on a code-drawn sphere or knob: `recipes/brushed-anisotropic-fake.md`. Cracks and bubbles inside a
glaze: `recipes/crackle-under-glaze.md`. Index: `recipes/README.md`.

## 12. Thin lines below a pixel: keep their energy

Scratches, hairline cracks, fibres, drying rims and engraved lines are often narrower than a pixel. Drawn at their true
width they flicker and break into dots; clamped to a pixel they get too strong and the surface darkens as it recedes.
Keep the line's **energy** (width × contrast) instead:
- `footprint = max(w, k·px)` (`px` = pixel size in the pattern's units from `fwidth`, k ≈ 0.6-1); draw the profile at
  `footprint` and scale its strength by `w / footprint`. A 0.2-pixel scratch becomes a 1-pixel line at 20 % strength:
  same average darkening, no gaps.
- Coverage form for a line `wide` pixels across at distance `across` pixels from its centre:
  `clamp(max(wide, 1)·0.5 + 0.5 − |across|, 0, 1) · min(wide, 1)`: full inside, one pixel of ramp, sub-pixel lines at
  proportional opacity.
- **Scratches have burrs.** A tool ploughing metal pushes material up beside the groove: relief
  `w · (−1.2·trench + 0.67·burr)`, `trench = gauss(d / footprint) · w / footprint`, `burr = gauss((d − 1.45 w) / footprint)`.
  The burr catches light as a bright thread next to the dark groove; that pair is what reads as a scratch, not a pen line.
- Feed the same filtered line into roughness and normal, not only albedo, and fade the normal part first (§3).
Numbers adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies),
`materials/lib/00_fibre.glsl` (`fibreCoverage`) and `wear/lib/01_directional_scuff_scratches.glsl`.

