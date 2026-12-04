# Choosing how to make a material

Read this when: a material job starts: the code-only policy, difficulty, method, real scale, budget, materials of loaded models.

Contents
1. Every material is generated in code
2. Render-time shading (A), baked PBR (B), or both
3. Real scale and texel density
4. Budget per profile
5. Materials of a loaded model
6. Painted details are lit, only light sources glow

---

## 1. Every material is generated in code

Materials in the `scenewright` set are **generated entirely in code**, in every profile. Scanned textures, photos and material
libraries are not used, **even CC0 ones**, and textures supplied by the user are not accepted either: this avoids
licensing risk and keeps one consistent method. Showcase means more detail in code, not a switch to files.

| Level | Examples | Method |
|---|---|---|
| Easy | Painted metal, rust, stone, brick, concrete, wood, porcelain, plastic | Code, `families-hard.md` |
| Medium | Fabric, leaves, soil, glass, clear liquids | Code plus physical layers (`layered.md`) |
| Hard | Human skin, hair, close-up food, foamy liquids | Code pushed as far as it goes (`families-organic.md`, `closeup.md`); **state the limits** in NOTES and at hand-off |

- When both **shape** and surface are hard (a cake, an animal), the user may choose a model through `scenewright-models` (its own
  workflow, with a licence check); its materials are then fixed per §5. If the user said "no assets", do not bring up
  models.

*Why the table matters:* in the pizza-studio demo and the materials lookdev tests, close-up food was "not yet usable"
with and without the skill, while rusty metal, brick and porcelain reached a decent level. Knowing the hard spots lets
you put the effort there and promise the right level.

## 2. Render-time shading (A), baked PBR (B), or both

| | A. Render-time shading | B. Bake PBR per material |
|---|---|---|
| Suits | Few natural materials (rock, sand, creatures), custom shader | Many man-made materials, engine PBR |
| Cost | Heavier fragment shader, almost no memory | Texture memory (count the MB), cheap shader |
| Strength | No tiling, unlimited world-space detail | Engine lights, shadows, IBL; easy to add materials |
| Details | `bake-and-shade.md` §1 | `bake-and-shade.md` §2-3, `templates/pbr-bake.js` |

**Combined** is the default for anything seen close up: bake the base (colour, large shape, AO) with B, and add a shader
detail layer in the object's real coordinates with A, only near the camera (`closeup.md`).

Generate on the CPU (`templates/matcore.js` in a Web Worker) when you need CPU data (collision, export), the device lacks
`EXT_color_buffer_float` or MRT, or the UI must never hitch (the smoother entry in the moss-brick/rusted-steel demo
did this). Otherwise bake on the GPU: faster and better looking (the GPU-baked moss in that example had clearly more
volume).

## 3. Real scale and texel density

- **Declare every material in metres:** `tile` = metres per repeat. Brick 0.215 × 0.065 m, mortar joint 10 mm, wood
  grain lines 2-5 mm apart, linen threads about 0.3 mm. Wrong scale looks like a toy even with the right colours.
- **Texel density** = resolution / metres per repeat; aim for about 1 texel per screen pixel at the usual distance. A
  wall seen from 3 m at 1080p and 50° FOV needs about 400 texels/m. An object inspected at 2 cm on screen cannot be
  covered by any texture: it needs a shader detail layer (`closeup.md`).
- **Three tiers:** far = large-scale variation (patches, big stains, low-frequency world noise) against tiling; middle =
  the baked texture; near = shader detail. Without the far tier you see a repeating pattern; without the near tier, blur
  or blocks when zooming.

## 4. Budget per profile

Profile from `SCENE-BRIEF.md` (`scenewright-director` `references/profiles.md`); default **light**.

| | Light | Showcase | Video |
|---|---|---|---|
| Texture per material | 512-1024², hero 1024² | 2048², hero 4096² | Maximum |
| Total texture | ≤ 150 MB (phones ≤ 80 MB) | As measured | As memory allows |
| Physical layers | `clearcoat`, `sheen`; `transmission` only on static objects, not redrawn per frame | `transmission`, `iridescence`, custom subsurface | All |
| Moving glass | Cheap path (`glass-liquid.md` §5) | Real `transmission` | `transmission` + accumulation |
| Close-up detail | Near only, 1-2 octaves | 3-4 octaves | Maximum |
| Bake at load | 256² first, refined later; longest frame < 50 ms | < 100 ms | Does not matter |

Texture MB per map: `w × h × 4 bytes × 1.33` (mipmaps); a full 1024² set (colour, ORM, normal) is about 16 MB.
`pbr-bake.js` `stats()` returns `textureMB`.

## 5. Materials of a loaded model

Models from `scenewright-models` (bought, downloaded, scanned, the user's own) are usually wrong in familiar ways. Check with
`checkPBR` and fix **in code**, without replacing the model's textures:
- **uniform roughness or metalness** → set from the real material (`physical-values.md`), vary with masks
  (`weathering.md`) and a detail layer (`closeup.md`);
- **lighting baked into colour** (scans) → reduce low-frequency albedo contrast in the shader (`observe-reference.md` §4);
- **albedo too bright or saturated** → pull into the real range (`checkPBR` warns);
- **missing layers** (a tomato's glossy coat, cheese translucency, a bottle's `transmission`) → `layered.md`.

With **model as a mould** (`scenewright-models` `references/model-guided.md`), the model brings no colour texture. Generate every
surface from the model's **region labels** (shirt, trousers, skin, hair...): one material per region from
`physical-values.md`, cause masks shared by colour and roughness, folds from normal curvature. A scanned texture may only
label regions, never supply colour.

Leave the source file alone: patch with `onBeforeCompile` (`bake-and-shade.md` §4) or set `MeshPhysicalMaterial`
parameters at load, and record the changes in NOTES. Loading, placing and lighting the model: `scenewright-models`
`integrate.md`.

## 6. Painted details are lit, only light sources glow

- Paint, decals and printed signs (boat eyes, a painted shop name, a poster) use **lit** materials with no emission:
  they darken with their surface at night and only catch the light that reaches them.
- Only real light sources may be unlit or emissive: lanterns, lit windows, screens, neon, lamps, fire.
- *Why:* in demo 11 the bow eyes were drawn with an unlit material and glowed on dark hulls; the user spotted it at once.
- Check: `selfLitDecals = 0` in the page's `__check()` (meshes that are not sources but use an unlit material or
  emissive above ~0.05).
