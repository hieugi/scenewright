# Layered materials

Read this when: a material needs clearcoat, sheen, translucency, anisotropy, transmission or iridescence, and you weigh the cost.

Contents
1. When one PBR layer is not enough
2. Clearcoat
3. Sheen
4. Light entering the material (approximate subsurface scattering)
5. Anisotropy
6. Transmission and volume
7. Iridescence
8. Cost and choice by profile
9. Writing your own shader (WebGPU, custom WebGL)
10. Recipes for layered and spectral effects

Sample parameters: `templates/physical-values.js` (`clearcoat`, `sheen`, `subsurface`, `anisotropy`, `attenuation`).

---

## 1. When one PBR layer is not enough

`MeshStandardMaterial` describes one opaque layer; real objects often have several.

| On the real object | Add | Examples |
|---|---|---|
| A sharp highlight on a duller coloured surface | Clearcoat | Tomato, glazed porcelain, car paint, varnish, oily food |
| Soft bright edges, darker face-on, fuzz | Sheen | Fabric, velvet, light dust, peach skin, hairy leaves |
| Light spreading inside, warm-edged shadows, thin edges glowing in backlight | Subsurface scattering | Skin, wax, cheese, tomato, leaves, milk, marble, rice |
| Highlight stretched in one direction | Anisotropy | Brushed metal, pan bottoms, hair, polished wood, pineapple fibres |
| See-through, background bends | Transmission + volume | Glass, water, oil, ice |
| Colour shifts with angle | Iridescence | Oil film, soap bubbles, insect wings, abalone |

*Why:* in the pizza-studio demo food was "like graphics" partly because everything was one opaque layer; a tomato is
glossy skin **over** translucent red flesh, and missing either shows at once.

## 2. Clearcoat

Do not default to `clearcoat` 1 with `clearcoatRoughness` near 0: that is fresh car paint or porcelain glaze. Fruit skin,
oily food and waxed wood have a thinner, blurrier coat (0.5-0.8 and 0.1-0.25); in the materials lookdev tests a tomato at
`clearcoat` 1 was "too glossy".

- `clearcoat` 0..1, `clearcoatRoughness` 0.0-0.15 for glaze and paint; `clearcoatNormalMap` when the coat has its own
  ripple (orange peel, tomato wrinkles).
- The layer below keeps its own, usually much higher, roughness (tomato: flesh 0.4-0.5, coat 0.05-0.1). The coat's IOR
  is about 1.5 (F0 0.04); it is sharp and strong at grazing angles. A worn coat (`weathering.md` §5) lowers `clearcoat`
  through a mask.
- **The coat has its own normal** (`clearcoatNormal`, from `clearcoatNormalMap`), separate from `normal`. Metallic
  flake paint uses that: tilted flake normals go into `normal` only, so they glitter under a mirror-smooth coat; flakes
  fade to the mean (and to extra base roughness) once a flake is under a pixel: `recipes/metallic-flake-paint.md`.

## 3. Sheen

- `sheen` 0..1, `sheenColor`, `sheenRoughness` 0.3-0.8. Fabric: `sheenColor` near the fibre colour but lighter; linen and
  cotton 0.3-0.6, velvet 1. Light dust is a pale grey sheen (`weathering.md` §4).
- Fabric also needs roughness 0.7-1, weave normals (`noise-patterns.md` §5) and **sparse stray fibres at the edges**; at a
  distance sheen replaces them.

## 4. Light entering the material (approximate)

Three.js r170 has no full subsurface scattering on `MeshPhysicalMaterial`. Approximations, cheapest first:

1. **Wrap lighting:** `NdotL_wrap = (NdotL + w) / (1 + w)`, `w` 0.2-0.5, plus a **scatter colour** in the transition
   `subsurfaceColor × (NdotL_wrap - max(NdotL, 0))`; patch `<lights_fragment_begin>` via `onBeforeCompile`. Enough for
   cheese, wax, rice.
   **Per-channel wrap** (red furthest, e.g. `w = (0.5, 0.25, 0.15)` for tomato and meat, `(0.35, 0.3, 0.2)` for cheese)
   warms the dark side instead of greying it, like light through tissue. The no-skill run in the lookdev tests used it
   and won the food case.
2. **Fast translucency** (Barré-Brisebois & Bouchard, GDC 2011): per light `H = normalize(L + N·δ)`,
   `I = pow(saturate(dot(V, -H)), p) × s`, add `subsurfaceColor × (I + ambient) × (1 − thickness) × light colour ×
   attenuation`; `δ` 0.1-0.5, `p` 2-8, `s` 1-4, thickness from a baked map (curvature, distance to edge). Three.js ships it
   in `examples/jsm/shaders/SubsurfaceScatteringShader.js` (MIT, Phong); port by adding after `RE_Direct( directLight, ... )`
   in `lights_fragment_begin` (same call sequence in r170). For leaves, ears, tomato slice edges, onion, backlit moss;
   combine with wrap.
3. **`transmission` + `thickness` + `attenuationColor`** with high roughness: blurred, tinted transmitted light. Good for
   thin or small things (slices, grapes) but costs as much as glass (§8).
4. **Screen-space SSS** (blur separated diffuse by depth): showcase, human skin.

Scatter radius per channel: `physical-values.js` `subsurface.radius` (skin ~1-3 mm red, milk and cheese larger).

Patches on `InstancedMesh` must go through `instanceMatrix` (`<begin_vertex>` applies it under `USE_INSTANCING`); reading
only `modelMatrix` breaks instanced seeds, toppings and drops.

**Check** under the lookdev **backlight** rig: scattering materials glow at thin edges, others go black there.

## 5. Anisotropy

- `anisotropy` 0..1, `anisotropyRotation`, `anisotropyMap` (r163+: direction in RG, strength in B).
- Direction follows geometry: circular on a pan bottom, one way on a brushed plate, along the strand for hair.
- Add **one-direction scratches** to the normal too (`noise-patterns.md` §3); anisotropy alone looks like glossy plastic.
- Polished wood and pineapple fibres: mild (0.2-0.4).

## 6. Transmission and volume

`transmission`, `ior`, `thickness`, `attenuationColor`, `attenuationDistance`, `dispersion` (r163+, diamonds and crystal
only). Glass and liquids: `glass-liquid.md`.

## 7. Iridescence

- `iridescence` 0..1, `iridescenceIOR` ~1.3, `iridescenceThicknessRange` [100, 400] nm, noise in
  `iridescenceThicknessMap` so colours swirl. Oil film, bubbles, insect wings, heat-tinted steel.
- Cheap version: a cosine palette on `dot(N, V)` plus noise (`noise-patterns.md` §6, the ray).
- **Not for opal or labradorite.** Their colour is Bragg reflection from ordered domains: each patch flashes one hue
  only near its own mirror angle and most patches are dark at any view. A film over the whole stone looks like oil:
  `recipes/opal-play-of-colour.md`.

## 8. Cost and choice by profile

Rough estimates on an integrated-GPU laptop at 1080p versus `MeshStandardMaterial`; re-measure with the HUD.

| Layer | Cost | Light | Showcase |
|---|---|---|---|
| clearcoat | + one specular evaluation | Yes | Yes |
| sheen | + one small evaluation | Yes | Yes |
| wrap, translucency (patch) | Very small | Yes | Yes |
| anisotropy | Small | Yes | Yes |
| iridescence | Small to medium | Few objects | Yes |
| transmission | **An extra scene render** into a screen-sized texture | Static scenes only, redraw on camera change | Yes |
| screen-space SSS | One full-screen blur | No | Yes |

Objects with the same set of physical layers share one shader program. Do not enable a layer at value 0 "for
completeness": enabling it already costs.

## 9. Writing your own shader

WebGPU or hand-written WebGL scenes (render styles: `scenewright-director/references/runtime.md`) have no `MeshPhysicalMaterial`:
- **specular:** GGX + Smith + Schlick, F0 from IOR (`f0FromIor`) or the metal colour;
- **clearcoat:** a second GGX with F0 0.04, scaling the layer below by `1 - F_coat`;
- **sheen:** Charlie or Ashikhmin (Estevez & Kulla 2017), or `sheenColor × pow(1 - NdotV, 5) × NdotL_wrap`;
- **scattering:** wrap and fast translucency (§4);
- **anisotropy:** anisotropic GGX (Burley 2012) with `αx`, `αy` from roughness and anisotropy.

State in NOTES which parts are approximations.

## 10. Recipes for layered and spectral effects

Rainbow bands on liquid metal summed over wavelengths (a field built so bands stay parallel, self-refraction, Cauchy
offsets): `recipes/liquid-metal-bands.md`. Stylized glass with per-channel refraction: `recipes/stylized-dispersion-glass.md`.
Flakes under a clear coat: `recipes/metallic-flake-paint.md`. Bragg domains of opal: `recipes/opal-play-of-colour.md`.
Structure at several depths inside a clear layer: `recipes/crackle-under-glaze.md`.

