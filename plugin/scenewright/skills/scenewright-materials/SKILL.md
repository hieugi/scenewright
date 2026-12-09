---
name: scenewright-materials
description: Creates and fixes materials for web 3D scenes entirely in code (Three.js, WebGL2): physically measured values, procedural PBR textures, layered materials, weathering, close-up detail, glass, liquids, food, fabric, wood, porcelain, checked in a lookdev room. Use whenever the user wants a material, texture or surface shader made or fixed; when something looks like plastic, fake or dull, tiles visibly or blurs when zoomed; when it needs rust, moss, dirt or age; or when a loaded model's materials need work. Lights are scenewright-lighting; shapes are scenewright-procedural; loading models is scenewright-models.
license: MIT
compatibility: Built and tested with Claude Code (Claude models); follows the Agent Skills format, so other clients can load it, untested there. Three.js / WebGL2 in a modern browser; the lookdev room is served over HTTP; templates tested with Node 20+.
metadata:
  suite: "scenewright"
  version: "0.44.1"
---

# scenewright-materials: how surfaces look

Sibling skills are named `scenewright-<name>` (scenewright-director, -procedural, -models, -lighting, -materials, -animation, -gameplay, -audio) — the same name in every host; the Claude Code plugin shows them as `scenewright:scenewright-<name>`.

A sub-skill of the `scenewright` set. For a **whole scene**, start from `scenewright-director`: it picks the profile (light / showcase /
video), writes `SCENE-BRIEF.md` and hands materials over **after the lighting has passed its clay render**
(`scenewright-lighting`). Narrow requests ("a mossy brick material", "this bottle looks like plastic") use this skill directly.

**Materials are generated in code only**, in every profile. Scanned textures, photos and material libraries are not
used, even CC0 ones and even textures the user supplies, to avoid licensing risk and keep one consistent method
(`approach.md` §1). Reference photos are for looking at, never for sampling into a texture.

Boundaries:
- Lights, shadows (including tinted shadows of transparent objects), environment, tone mapping, exposure →
  `scenewright-lighting`, whose standard rigs this skill uses for lookdev and whose situational rigs it uses for presentation.
- Shape (toppings, cloth folds, a bottle's shell) → `scenewright-procedural`. This skill owns surfaces, contact zones and
  surface AO.
- 3D models (source, licence, loading) → `scenewright-models`. This skill fixes a loaded model's materials, in code.

## Five core principles

1. **Physical values first, colour second.** Materials differ in roughness, coating, translucency and clarity, not just
   colour. Take values from `templates/physical-values.js` (52 measured materials) and run `checkPBR`.
   *Why:* "looks like plastic" is almost always uniform roughness plus an albedo too bright or too saturated.
2. **A material is a stack of layers with reasons, in a fixed order:** stable coordinates (metres) → structure (brick
   grid, grain, weave) → base → coating → cause-driven damage → dirt and wetness → pixel-filtered micro detail → PBR
   channels. One `wear` parameter drives the chain (`weathering.md` §10). Every channel reads **the same masks**.
   *Why:* real objects are layered (a tomato is glossy skin **over** translucent red flesh); if each channel has its own
   noise, dirt does not line up with wear and the eye notices.
3. **Damage clusters and follows causes:** dust on upward faces and in crevices, wear on edges, rust running down,
   grease where hands touch; most of the surface stays clean. Every deposit (moss, rust, dust) varies with thickness and
   age.
   *Why:* uniform noise reads as "pattern", not "old"; single-colour moss was called "fake paint" in two rounds of the
   materials lookdev tests.
4. **Right at every distance:** far, large-scale variation and no visible tiling; near, shader detail in real
   coordinates and no sparkle; detail sized in real metres.
   *Why:* studio and product viewers zoom right in, and sparkle while orbiting is a flaw everyone sees.
5. **Judge in the lookdev room, present with presentation lights.** The lookdev room (`lookdev.md`: standard rigs, grey
   and chrome balls, turntable, per-channel views) exists to **find** faults. The page delivered to the user is **lit to
   show the material off** (`presentation.md`): bright panels to reflect, key:fill about 3:1, rim or backlight, exposure
   compensation, highlights checked by numbers. Do not change a material to suit a shot; change the lights.
   *Why:* in one round of the materials lookdev tests the no-skill runs won 3 of 4 cases, and in **all four** the
   with-skill images had lower highlights because the evaluation rig was reused for presentation: correct but dull.

Two habits:
- **Match the real object's strength.** Every effect (glaze ripple, coating, refraction, translucency, moss volume)
  starts weak and rises only until it matches the reference. What reads at zoom 1 must be the **identifying feature**
  (knife marks on a board, threads in cloth, mortar joints).
  *Why:* an early lookdev round was lost on over-rippled glaze ("bumpy"), tomato skin "too glossy" and a hand-written oil
  refraction where "the whole label shows through".
- **Break physics only for a stylised goal written in NOTES** ("toy look, saturated colours"). Otherwise keep `checkPBR`
  clean.

## Workflow

**Step 0 - Take the job.** With a `SCENE-BRIEF.md`, take profile, material list, references and the "already praised"
list from it. Without one, infer the profile ("showcase", "advert", "zoom right in" → **showcase**; game, many objects,
public web, phones → **light**; unclear → **light**) and say which you chose. Write the budget in NOTES: texture sizes,
total MB, layers used, real `transmission` or the cheap path.

**Step 1 - Observe the real thing** (`observe-reference.md`): colour in mid light, highlight width, coatings,
translucency, where dirt sits and why, the smallest detail size. Ask for a reference photo at the right moment (one
question; to understand and let the critic compare, **never as a texture**).

**Step 2 - Check difficulty** (`approach.md` §1):

| Easy | Medium | Hard |
|---|---|---|
| Painted metal, rust, stone, brick, concrete, wood, porcelain, plastic | Fabric, leaves, soil, glass, clear liquids | Human skin, hair, close-up food, foamy liquids |
| `families-hard.md` | Code plus physical layers (`layered.md`) | Code pushed as far as it goes (`families-organic.md`, `closeup.md`); **state the limits** up front and at hand-off |

**Step 3 - Choose the method** (`approach.md` §2-3): render-time shading, baked PBR (`templates/pbr-bake.js` on the
GPU, `templates/matcore.js` on the CPU in a Worker), or both (default for anything seen close up). Scale in metres.

**Step 4 - Build in the order of principle 2:** physical values (`physical-values.md`) → patterns (`noise-patterns.md`,
`families-*.md`) → physical layers (`layered.md`, `glass-liquid.md`) → damage (`weathering.md`) → large-scale variation
and close-up detail (`closeup.md`).

**Step 5 - Check in the lookdev room** (`lookdev.md` §6): 3 rigs × zoom 1-3 plus a turntable sequence under the rig
that matters most (glass, food: backlight; metal, porcelain: studio); **per-channel views**
(`?debug=albedo|rough|metal|ao|normal`), since a good image can hide a broken channel; `check.json` clean (no errors, no
`checkPBR` warnings, bake `maxFrameMs` within budget); an image-only critic with a fixed question list, at most 2 rounds,
one main variable changed per round.

**Step 6 - Build the presentation page** (`presentation.md`): write the 3-line presentation intent in NOTES; use
`scenewright-lighting` presentation lighting and exposure (`units-exposure.md` §6, e.g. `?look=present`), not the lookdev rigs;
check highlights, shadows, background and subject colour by numbers (`meterCanvas({ targets })`); if a number misses,
fix the lights.

**Step 7 - Deliver:**
- **Reusable API:** each material is a function or module taking `{ seed, wear, quality, tile }`, usable in the lookdev
  room (`?lib=`) and in the scene;
- NOTES: materials, key parameters and the source of each value, measurements (texture MB, bake time, longest frame,
  highlight levels), remaining limits;
- keep the "already praised" list after each feedback round and re-check it before the next delivery.

## By profile

Same split as `scenewright-lighting`. **Cut detail, not correctness:** `checkPBR`, the identifying feature at zoom 1 and
real-object strength hold in every profile.

| | Light (most browsers) | Showcase (close inspection) |
|---|---|---|
| Layers | Base + main layer; drop layers invisible at normal distance | Full stack |
| Texture per material | 512-1024², total ≤ 150 MB (phones ≤ 80 MB) | 2048², hero 4096² (baked in tiles) |
| Close-up detail | 1-2 octaves, hero only | 3-4 octaves, everything seen close |
| Physical layers | `clearcoat`, `sheen`, wrap translucency | Plus `transmission`, `iridescence`, fast translucency |
| Glass and liquid | Cheap path: env reflection + Fresnel (`glass-liquid.md` §5) | Two-layer glass + `transmission` liquid (`glass-liquid.md` §2) |
| Shape detail (cheese bubbles, knife marks, moss) | Normal map and height | Real geometry or displacement up close |
| Generation at load | GPU bake, 256² first; longest frame < 50 ms | Same, in tiles; < 100 ms |

## Symptom lookup

| Symptom | Usual cause | Fix | Read |
|---|---|---|---|
| Dull, flat, "not appetising" | Lookdev rig used for presentation; no panels in env; no exposure compensation | Presentation lights, env panels, rim, numeric highlight check | `presentation.md` |
| Looks like plastic | Uniform roughness; albedo too bright or saturated; specular raised for "shine" | Roughness varying by cause; albedo from the table; gloss from a patchy coat | `physical-values.md`, `layered.md` §2 |
| Food like rubber, sauce like cardboard | High base specular; wet everywhere; flat sauce | Wetness as a patchy reflective coat; base `specularIntensity` 0.3-0.5; translucency; lumpy, thick sauce | `families-organic.md` §1, §3 |
| Cut fruit washed out, pale pink | Wet layer everywhere or mirroring the softbox; too much transmission | Small wet patches; keep the `?debug=albedo` colour; per-channel wrap | `families-organic.md` §1, `layered.md` §4 |
| Dish not recognisable | Iconic shapes (one cheese disc, identical slices) | Build it as it is made: torn cheese showing sauce, uneven toppings | `families-organic.md` §1 |
| Bumpy porcelain | Normal/bump on the body (clearcoat ignores the body `normalMap`) | Body normal ≈ 0; faint ripple on `clearcoatNormalMap` only | `families-hard.md` §5 |
| Moss looks painted on | One flat green; no edge sheen or backlit glow | Hue and value in large patches; edge sheen; yellow backlit glow | `weathering.md` §8 |
| Label text visible from inside the bottle | `DoubleSide` label with one texture | Two meshes or `gl_FrontFacing`; inner face plain paper | `glass-liquid.md` §4 |
| Liquid invisible through glass, odd refraction | Glass and oil both `transmission`; hand-written refraction | Thin glass as blended reflection layers, oil with standard `transmission` | `glass-liquid.md` §2 |
| Even damage, tiling visible from afar | No zone mask; non-integer noise period; no macro variation | `zone`, coverage by percentile; world-space macro variation | `weathering.md` §1, `noise-patterns.md` §1 |
| Blurry or blocky when zoomed | Baked texture only | Shader detail layer in real coordinates | `closeup.md` §2 |
| Sparkle while orbiting | Fine normals + low roughness; `geometryRoughness` ignores normal maps | Specular AA on the perturbed normal; fade sub-pixel octaves; Toksvig | `closeup.md` §3 |
| Page freezes while loading | GPU → CPU readback; 2048² in one frame | Stay on the GPU, 256² first, tiled bake | `bake-and-shade.md` §3 |
| Grey, dead metal | Metalness 0 with grey, or 0.5; empty env | Metalness 0 or 1; env with panels | `physical-values.md` §4 |
| Only works under one rig | Compensating for the lighting | Must be right under all three rigs | `lookdev.md` §7 |
| Wrong scale, toy-like | Bricks, grain, threads not at real size | `tile` in metres | `approach.md` §3 |

## Technique chooser

| Content | Technique | Read |
|---|---|---|
| Many man-made materials | Material table → MRT bake albedo/ORM/height → Sobel normal, kept on the GPU | `bake-and-shade.md` §2-3, `pbr-bake.js` |
| Natural materials, custom shader | Shared detail texture + multi-scale triplanar + `matId` branches | `bake-and-shade.md` §1 |
| Wetness, anti-tiling, triplanar, close-up detail on an existing material | `onBeforeCompile` patch, verify every `replace` | `bake-and-shade.md` §4 |
| Rust, peeling paint, dust, moss, edge wear, streaks, wetness | Cause masks × zone mask; `wear` | `weathering.md` |
| Gloss over colour (tomato, porcelain, car paint, varnish) | Moderate `clearcoat` | `layered.md` §2 |
| Fabric, velvet, light dust, moss edges | `sheen` + weave | `layered.md` §3 |
| Cheese, skin, wax, leaves, fruit slices | Wrap + fast translucency | `layered.md` §4 |
| Brushed metal, wood grain | Anisotropy + one-direction scratches | `layered.md` §5 |
| Glass, bottles, liquids, labels | r170 transmission rules, two-sided label | `glass-liquid.md` |
| Food, plants, fabric, skin / metal, brick, stone, wood, porcelain, plastic / paper, card | Family recipes | `families-organic.md` / `families-hard.md` / `families-paper.md` |
| Objects seen close up | Shader detail in real coordinates; specular AA | `closeup.md` |
| A loaded model's materials | `checkPBR`, fix in code, keep its textures | `approach.md` §5 |
| Text, labels, decals | Canvas 2D, aged with `destination-out` | `bake-and-shade.md` §5 |

## Templates

| File | Contents |
|---|---|
| `templates/physical-values.js` | 52 measured materials (CC0 database and papers, estimates marked), `checkPBR`, `f0FromIor`, `GREY_RAMP`. Test: `tests/physical-values.test.mjs` |
| `templates/matcore.js` | CPU (Node, Worker, browser): seamless noise, Voronoi, scratches, damage masks, cavity, convexity, Sobel normal, `bakeSurface`. Test: `tests/matcore.test.mjs` |
| `templates/pbr-bake.js` | Three.js r170 `PBRBaker`: GPU MRT bake kept on the GPU, 256² first, tiled large sizes, per-material size, `onAssign`, `onPreview`, `stats()`; plus `GLSL_NOISE`, `EXAMPLES`, `scaleUV` |
| `templates/paper.js` | CPU paper surface: tileable fibre (Worley pebbles + value noise + curved fibres) packed RGBA (normal, tooth, cloud), `sheetLines`, `toothRelRms`; adapted from papertrails (MIT). Test: `tests/stylized-look.test.mjs` |
| `templates/lookdev/` | Lookdev room: `scenewright-lighting` standard rigs, grey and chrome balls, grey ramp, turntable, 4 zoom levels, A/B, `?debug=`, `?lib=`, `scenewright-director` contract |

## Reference map

| Read | When |
|---|---|
| `references/approach.md` | At the start: code-only policy, difficulty, method, real scale, budget, loaded models |
| `references/presentation.md` | Before building the page the user sees |
| `references/physical-values.md` | Choosing albedo, roughness, F0, IOR, absorption, scattering; sources |
| `references/bake-and-shade.md` | Implementing bakes, shader patches, decals, ground maps |
| `references/noise-patterns.md` | Seamless noise, licensed noise sources, Voronoi, masks, patterns |
| `references/layered.md` | Clearcoat, sheen, translucency, anisotropy, transmission, iridescence; cost |
| `references/weathering.md` | Any ageing, dirt, wetness, moss, `wear` |
| `references/families-hard.md` | Metal, brick, stone, concrete, wood, porcelain, plastic |
| `references/families-organic.md` | Food, leaves, fabric, skin; limits of code |
| `references/families-paper.md` | Paper and card: fibre in code, cut edge, printed art, diffuse-only light (papercraft / diorama looks, books, posters, boxes) |
| `references/glass-liquid.md` | Glass, liquids, labels, cheap path, transparent shadows |
| `references/closeup.md` | Anything the camera gets close to; periodic patterns without moire (analytic box filter); rooms behind windows (interior mapping) |
| `references/observe-reference.md` | Asking for and reading reference photos; baked-in lighting on models |
| `references/lookdev.md` | Running the lookdev room, check rounds, critic questions |
| `references/recipes/README.md` | One specific surface (sawn plank wood, satin weave, liquid-metal bands, dispersion glass, brushed metal on a fake sphere, moss on limbs, texel-art layers, crack networks, water rings, flake car paint, hammered metal, crackle glaze, Damascus steel, opal): read the index, open only the matching recipe |

## Licensing

- abyssal-garden (MIT, original author Noniv): techniques paraphrased and credited; verbatim code keeps the MIT notice.
- papertrails and papercraft (© 2026 Shikhar, MIT): `templates/paper.js` and `families-paper.md` adapt their paper
  fibre and paper-look numbers; credited in place, licence text in `THIRD_PARTY_NOTICES.md`.
- glsl-studies (© 2026 Gökay Aydoğan, MIT): `hierCracks()` in `templates/matcore.js` and the recipes and sections
  marked "glsl-studies" adapt its designs and numbers; credited in place, licence text in `THIRD_PARTY_NOTICES.md`.
- shader-skills (© 2026 Gökay Aydoğan, MIT): `recipes/hex-tiling.md` follows its sampling study (method from
  Mikkelsen 2022); code newly written, credited in place, licence text in `THIRD_PARTY_NOTICES.md`.
- Other `templates/` code is new and free to use; literature formulas (fast translucency, specular AA, Toksvig) are
  re-implemented and credited by name.
- Physical values: the Physically Based database (CC0) and the papers in `physical-values.md`; numbers only.
- Copied noise must be MIT or Apache-2.0 (`noise-patterns.md` §1); not lygia.
