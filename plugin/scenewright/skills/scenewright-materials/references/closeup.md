# Materials that hold up close

Contents
1. When it is needed
2. Unlimited zoom detail: baked base + shader detail layer
3. Stopping highlight sparkle when zooming out or orbiting
4. Small objects are real geometry; contacts have reasons
5. View-dependent effects
6. Verification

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
- **Switch on by pixel footprint, not distance:** `k = smoothstep(2.0, 0.5, fwidth(p_local) × frequency)`; octaves under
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
