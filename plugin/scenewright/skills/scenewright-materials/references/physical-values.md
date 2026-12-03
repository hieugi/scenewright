# Physical values for PBR materials

Read this when: you choose albedo, roughness, F0, IOR, absorption or scattering values and their sources.

Tables and checker: `templates/physical-values.js` (tested). Numbers come mostly from the Physically Based database
(CC0), gaps from colour-measurement papers; **estimates are marked**. All colours are **linear** sRGB.

Contents
1. Why physical values come first
2. Albedo: real range, colour from photos
3. Roughness: highlight width, common ranges, variation
4. Metals: F0 colour, no diffuse
5. Dielectrics: F0 and IOR
6. Absorption (liquids, glass) and subsurface scattering
7. Using `physical-values.js`
8. Sources

---

## 1. Why physical values come first

- Glazed ceramic, varnished wood and glossy plastic can share a colour; the eye separates them by highlight width,
  coating, translucency and sheen. Base colour spans only 0.02 (charcoal) to 0.9 (fresh snow) in linear luminance, most
  objects 0.05-0.7. "Plastic" is nearly always uniform roughness + too bright or saturated albedo.
- *Why:* colour set by eye under one light is right only under that light; physical values hold under any light, as
  `scenewright-lighting` sets lights in lux.

## 2. Albedo

| Material | Linear luminance | sRGB | Source |
|---|---|---|---|
| Super-black paint (Musou) | 0.006 | 18 | pb |
| Charcoal | 0.02-0.04 | 39 | pb, lag11 |
| Tyre rubber, fresh asphalt | 0.023 / 0.04 | 42 / 58 | pb, lag11 |
| Worn asphalt | 0.12 | 99 | lag11 |
| Rust | 0.08 (red-brown) | `#764423` | pb |
| Red brick | 0.13 | `#8c5746` | pb |
| Dry bare soil | 0.17 | `#816f5d` | lag11 (hue: estimate) |
| 18 % grey | 0.18 | 118 | grey card |
| Grass, green leaves | 0.12 | `#5b6639` | pb (lag11's 0.25 is full-spectrum albedo) |
| Human skin dark / light | 0.17 / 0.54 | `#916b4f` / `#e7b99f` | pb (Skin V / II) |
| Desert sand | 0.39-0.40 | `#b1a784` | pb, lag11 |
| Oak / beech | 0.38 / 0.50 | `#c69e80` / `#d4b69b` | dzu18 / bab04 |
| Fresh concrete | 0.51-0.55 | 189 | pb, lag11 |
| White porcelain | 0.74 | `#e0e0dd` | pb |
| White marble | 0.80 | `#ebe6e1` | pb |
| Fresh snow | 0.80-0.90 | 237 | pb, lag11 |
| Spectralon (calibration) | 0.99 | 254 | pb |

Full list (50+ materials incl. food and fabric): `MATERIALS` in the template.

**Colour from a photo:** photo colour = albedo × light × exposure × tone mapping. A tomato in late sun can read `#ff6a3d`
while its albedo is about `#9a493f`; using the photo colour counts the light twice (glowing, oversaturated, plastic).
Sample evenly lit areas without highlight or shadow, ideally next to a grey card: divide by the card and multiply by 0.18
(linear). Without a card, convert to linear (`srgbToLinear`), bring luminance into the table's range and **keep the hue,
fix the value**. Web and food-advert photos are boosted; desaturate first. More: `observe-reference.md` §3.

## 3. Roughness

Most sources do **not** measure roughness; the ranges below are practical estimates to verify by eye in lookdev.

| roughness (glTF perceptual, GGX α = r²) | Highlight of a small light |
|---|---|
| 0-0.05 | Sharp mirror image (still water, chrome, glass) |
| 0.1-0.25 | Blurred but recognisable (gloss paint, tomato skin, varnish) |
| 0.3-0.5 | Wide soft streak (skin, semi-gloss plastic, brushed metal) |
| 0.6-0.8 | Only a brighter area opposite the light (raw wood, brick, bread) |
| 0.85-1 | Almost none (fabric, dry soil, sand, charcoal) |

| Group | roughness |
|---|---|
| Water, glass, liquids | 0-0.05 |
| Chrome, mirror | 0.03-0.12 |
| Glazed porcelain, car-paint clear coat, polished marble | 0.03-0.15 |
| Glossy plastic | 0.05-0.2 |
| Tomato skin, melted cheese, sausage fat | 0.15-0.5 |
| Human skin | 0.35-0.6 |
| Brushed stainless, aluminium | 0.2-0.5 |
| Raw wood, leather | 0.4-0.85 |
| Concrete, brick, asphalt, bread crust | 0.6-0.95 |
| Fabric, dry soil, sand, charcoal | 0.8-1 |

**Roughness must vary.** Handled spots and worn edges are glossier; dust, crevices and pits rougher; water, oil and
fingerprints glossier than the base; grain varies it (latewood vs earlywood, crystals vs matrix). Drive it from noise and
curvature/AO, about ±0.1-0.2 around the middle of the range. *Why:* broken-up highlights are how the eye reads "real and
used"; uniform roughness is the clearest CG tell, clearer than wrong colour.

## 4. Metals

**Metals have no diffuse**: their colour is F0. In Three.js `metalness = 1`, `color` = F0.

| Metal | Linear F0 | sRGB | Luminance |
|---|---|---|---|
| Silver | 0.991 0.985 0.974 | `#fefdfc` | 0.99 |
| Aluminium | 0.916 0.923 0.924 | `#f5f6f6` | 0.92 |
| Gold | 1.0 0.773 0.307 | `#ffe496` | 0.79 |
| Brass | 0.910 0.778 0.423 | `#f5e4ae` | 0.78 |
| Copper | 0.932 0.623 0.522 | `#f7cfbf` | 0.68 |
| Chrome | 0.654 0.685 0.701 | `#d3d8da` | 0.68 |
| Stainless steel | 0.669 0.639 0.598 | `#d6d1cb` | 0.64 |
| Iron | 0.530 0.513 0.494 | `#c0bebb` | 0.51 |
| Titanium | 0.441 0.400 0.361 | - | 0.41 (dark exception) |

Source: pb (from complex refractive indices, OpenPBR appendix D); lag11 similar. pb's gold red channel 1.059 is clamped
to 1.

- Real metals have F0 luminance ≥ ~0.45 (lag14: sRGB 186-255). Darker means a diffuse colour was entered, or it is really
  a dielectric.
- **Rust, oxides, patina and paint are dielectrics** (metalness 0); painted steel shows steel only at chips.
- **No "half metal":** 0.5 is not dull metal. Intermediate values only at mask transition pixels. Dull metal =
  metalness 1, higher roughness, slightly darker F0.
- Brushed metal: `anisotropy` 0.6-0.8 (direction via `anisotropyRotation` or `anisotropyMap`).

## 5. Dielectrics: F0 and IOR

`F0 = ((n − 1)/(n + 1))²` (`f0FromIor`); almost every dielectric is ≈ 0.02-0.05 (**about 4 %**). Set `ior` from the
table rather than tuning `specularIntensity`/`reflectivity` by feel.

| Material | IOR | F0 |
|---|---|---|
| Ice | 1.31 | 0.018 |
| Water | 1.333 | 0.020 |
| Milk | 1.348 | 0.022 |
| Human skin | ~1.4 | 0.028 |
| Cooking oil, olive oil | 1.47 | 0.036 |
| PP, acrylic (PMMA) | 1.49 | 0.039 |
| Common glass | 1.5-1.52 | 0.040-0.043 |
| Honey | 1.504 | 0.041 |
| Quartz | 1.54 | 0.045 |
| PC, PET | 1.58 | 0.051 |
| Bitumen | 1.6 | 0.053 |
| Sapphire | 1.77 | 0.077 |
| Diamond | 2.42 | 0.172 |

Source: pb (refractiveindex.info); lag11 for milk, skin, quartz, diamond. Unknown IOR → 1.5 (F0 0.04): differences
between common substances are smaller than roughness errors. `MeshStandardMaterial` fixes F0 at 0.04; change `ior` on
`MeshPhysicalMaterial` mainly for water, ice and gems.

## 6. Absorption and scattering

**Absorption (liquids, glass):** `transmission = 1`, `thickness` (m, or `thicknessMap`), `attenuationColor`,
`attenuationDistance`: after `attenuationDistance` metres the light is left with exactly `attenuationColor`
(Beer-Lambert). From σa (cm⁻¹): `color = exp(−σa · d_cm)`. Keep `color` white; **a liquid's colour lives in
attenuation**. *Why:* red wine is near black in the middle of a full glass and pinkish at the thin edge; a red `color`
makes both the same, like red plastic.

| Material | attenuationColor | attenuationDistance | Source |
|---|---|---|---|
| Clear water | 0.743 0.956 0.983 | 1 m | pb (measured σa) |
| Ice | 0.813 0.959 1.0 | 1 m | pb (σa) |
| Common glass | 0.248 0.636 0.587 | 0.1 m | pb (σa); a 10 cm edge is green |
| Green bottle glass | 0.25 0.55 0.12 | 3 mm | **estimate** |
| Red wine | 0.31 0.081 0.053 | 1 cm | pb (Narasimhan et al. 2006) |
| Olive oil | 0.738 0.687 0.091 | 1 cm | pb colour; distance **estimate** (the template's `oliveOil` uses a tuned value) |
| Honey | 0.831 0.571 0.037 | 1 cm | pb colour; distance **estimate**, dark honey 3-5 mm |

**Subsurface scattering:** mean free path per channel, red furthest. Three.js has no full SSS; approximate with
`transmission` + small `thickness`, wrap lighting or softened normals (`layered.md` §4). Use radii to size the softness:
5 mm is obvious on a 6 cm tomato, invisible on a metre-scale face.

| Material | Radius R / G / B (mm) | Source |
|---|---|---|
| Light skin | 4.8 / 1.7 / 1.1 | pb (Jensen et al. 2001, Donner & Jensen) |
| Dark skin | 3.7 / 1.4 / 0.7 | pb |
| Milk | 18 / 10 / 3.5 | pb |
| Cream | 15 / 4.7 / 2.5 | pb |
| Marble | 8.5 / 5.6 / 4.0 | pb |
| Ketchup (used for tomato) | 4.8 / 0.6 / 0.4 | pb |
| Snow | 2 / 2 / 10 | pb |
| Chocolate | 1 / 0.5 / 0.25 | pb |
| Mozzarella | 5 / 3 / 1.5 | **estimate** (denser than milk) |
| Pizza dough | 1.5 / 1 / 0.6 | **estimate** |
| Green leaf, basil | 1 / 1 / 0.5 | **estimate** |

Candle wax: treat like marble (**estimate**).

## 7. Using `physical-values.js`

```js
import { MATERIALS, checkPBR, GREY_RAMP, f0FromIor } from './physical-values.js';
const v = MATERIALS.tomatoSkin;
const mat = new THREE.MeshPhysicalMaterial({
  roughness: (v.roughness[0] + v.roughness[1]) / 2,   // then vary it with a roughnessMap
  metalness: v.metalness, ior: v.ior ?? 1.5,
});
mat.color.setRGB(...v.albedo);                         // albedo is already linear sRGB
```

- Helpers: `srgbToLinear`, `linearToSrgb` (exact piecewise curve), `luminance` (Rec.709, linear).
- **In-page check:** with `?check=1`, run `checkPBR` on every scene material and write
  `window.__check().materials = { warnings: { 'tomato-skin': [...] } }` (extends the `scenewright-director` contract, next to
  `scenewright-lighting`'s `light`). Thresholds and their reasons are commented in the code. For textured materials check the mean
  albedo, not one pixel.
- **Grey ramp:** `GREY_RAMP` (0.03 … 0.9) and `GREY_18` are linear grey swatches (roughness ~0.9) placed next to the
  material in lookdev. A correct material sits inside the ramp (food and wood around 0.09-0.6, nothing ordinary above
  0.9); if it drifts away from the ramp when the light changes, the fault is the material.

## 8. Sources

| Code | Source | Use |
|---|---|---|
| pb | Physically Based database, Anton Palmqvist and contributors: https://physicallybased.info, API `https://api.physicallybased.info/v2/materials`, https://github.com/AntonPalmqvist/physically-based-api (itself citing refractiveindex.info, spectraldb.com, Jensen et al. 2001, OpenPBR) | CC0 1.0 |
| lag11 | S. Lagarde, "Feeding a physically based shading model" (2011), https://seblagarde.wordpress.com/2011/08/17/feeding-a-physical-based-lighting-mode/ | Numbers only |
| lag14 | S. Lagarde, "DONTNOD physically based rendering chart for Unreal Engine 4" (2014), https://seblagarde.wordpress.com/2014/04/14/dontnod-physically-based-rendering-chart-for-unreal-engine-4/ | Numbers only |
| dzu18 | L. Dzurenda, BioResources 13(1):1525 (2018): oak L* 68.1, a* 10.2, b* 21.4 | Measured |
| bab04 | Babiak et al. 2004, cited in Dzurenda, BioResources 17(1):1690 (2022): beech L* 75.96, a* 6.62, b* 17.63 | Measured |
| tur20 | Turgay & Esen (2020), Journal of Food and Health, https://dergipark.org.tr/en/pub/jfhs/article/585650: basil L* 55.14, a* −17.13, b* 27.76 | Measured |
| bread | https://pmc.ncbi.nlm.nih.gov/articles/PMC7823311/ , https://pmc.ncbi.nlm.nih.gov/articles/PMC7603150/: wheat crust L* 51-60 | Measured |
| tomato | https://www.redalyc.org/journal/5770/577074698004/html/ (L* 37-49); patent US 7625592 (b* 15-25, hue 25-40°) | Measured |
| lek88 | J. Lekner, M. C. Dorf, "Why some things are darker when wet", Applied Optics 27(7):1278 (1988) | Facts |

CIELAB (D65) is converted to linear sRGB with the standard CIE → XYZ → sRGB formulas. Items marked **estimate**
(mortar, moss, wet soil, fabrics, leather, tomato flesh, mozzarella, dough, pepperoni, green bottle, example plastic and
paint colours, SSS radii not in pb, most roughness ranges) have no direct measurement; replace them, with the source,
when better data turns up.
