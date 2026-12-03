# Building in code from a model ("model as mold")

Read this when: a model should give only the shape while colour is made in code (model as mould): when to suggest it, the relightable impostor, region labels, decimated mesh, measurements only.

A third option between **fully code-drawn** and **full model**. The model (source A, B or C1) contributes only what code
does badly — **shape** (silhouette, proportions, folds, posture); the surface (color, roughness, dirt, wetness) is generated
in code by `scenewright-materials`. Scanned or bundled textures **don't ship**, so the page is far lighter.

*Why* (desert-island test scene): a seated person shaped from a scan (206 MB original package), colored in code, cost only
22 KB more than the scanned-color version. In the main shot (about 58 px tall at 1080p, fixed camera) the user found it
"realistic, no problem" (SSIM 0.92–0.99 against the scanned colors; a blind critic called it a tie at sunset and at night).
In a close-up (about 550 px) it looked fake — plainer shirt, uniform hair, no beard — and the critic picked the scan. So
the skill offers the option and suggests it when the user can't decide.

Contents
1. When to suggest it
2. Three forms, by camera freedom
3. Form 1 workflow
3b. Molds for large objects in wide scenes
4. Limits to state up front

## 1. When to suggest it

Decide by the **object's on-screen size at the closest camera distance**, not by what the object is.

| Situation | Suggest |
|---|---|
| Organic object or person that needs the right shape; fixed or distant camera; under about 1/8 of frame height at its closest | **Model as mold.** Light, doesn't look fake at this size, no scanned imagery on the page. |
| The viewer gets right up to the hero object (it fills most of the frame), realism is the goal | **Full model** (the model's textures, tuned in code per `scenewright-materials` `approach.md` §5). |
| Clear geometry (table, lamp, bottle, rock), or a stylized / fantasy scene | **Code**; no model needed. |
| No model yet, organic object needs the right shape | Ask for a model source (A or B) first, then choose between the first two rows. Don't build people or animals in pure code when they must look real: the shape is the hard part, not the material. |

If the user can't decide, propose from the table with **one sentence of reasoning that has numbers**: on-screen size,
weight of each option, and where it will look fake. Example: "The person is only about 60 px tall and the camera never
gets close, so I suggest taking the shape from the model and generating color in code. The page is about 400 KB lighter
and contains no scanned imagery; seen very close, the shirt looks plainer than the scan."

If a full model is already in use and the object turns out small on screen, suggest switching as an optimization: build it
alongside, A/B, and let the user decide.

## 2. Three forms, by camera freedom

| Form | When | What ships | What's taken from the model |
|---|---|---|---|
| **Relightable impostor** | Fixed camera, or rotating only within a narrow range around one direction | One quad + normal map (with AO), depth, region labels, alpha; an invisible proxy for shadows | Silhouette, folds, AO, 3D position per pixel |
| **Decimated mesh + code materials** | Camera moves around the object but doesn't get very close | Decimated GLB (meshopt) without color textures; region labels in vertex colors or one material per region | 3D shape, regions |
| **Measurements only** | Objects repeated many times or needing variants (trees, rocks, shells, driftwood) | No file; a `scenewright-procedural` generator | Proportions, cross-section curves, detail distribution, measured in Blender |

Form 1 is lightest on the GPU and keeps the most detail, but is correct only from the baked direction. Beyond about ±10°
of camera change, bake several view sets or switch to form 2.

## 3. Form 1 workflow (templates)

Scripts in `templates/blender/impostor_*.py`, chained by `impostor_run.sh` (copy into the project, set `MODEL`, `OUT`,
`VIEWS`). Each script's header lists its options and outputs; below are the decisions and the traps. Blender runs as
everywhere in this skill (`-b --factory-startup --disable-autoexec`, Cycles CPU); post-processing uses Blender's bundled
Python (numpy + OpenImageIO). `tests/blender-impostor.test.mjs` checks every channel of a known test model analytically.

1. **Object frame L** (meters, +Y up, +Z front, +X the object's left). A model through `convert.py` works as is; for a
   custom origin (ground contact, seat point) write `frame.json` with a `pivot` the card plane passes through. All scripts
   take the same `--frame`, `--scale`, `--yaw` and reread `work/model.json`, so the mesh matches vertex for vertex.
2. **Views match the scene camera**: `--views az:el:name` (az about +Y, 0 = camera in front, 180 = behind; el > 0 looks
   down). Several angles → several sets; the page picks the nearest. Placement:
   `rotation.y = atan2(cam.x − O.x, cam.z − O.z) − az`.
3. **Bake unlit layers** (`impostor_bake.py`): orthographic and supersampled — world-space normal and position (view
   space and depth are derived later, independent of Cycles' camera conventions), self-occlusion AO, coverage, optional
   albedo. The bake surface must be a **non-zero** emission. *Why:* Cycles
   treats a shader with no non-zero closure as transparent; rays pass through and write back-face AOVs, so positions
   accumulate and depth is wrong while the image looks fine.
4. **Region labels** (`impostor_labels.py`, optional): one id per pixel (shirt, skin, hair...) from the exact bake
   camera. Prefer existing labels (`--source material` or `attribute:NAME`). Single-mesh scans: `--source classify`
   (`impostor_labels_example.json`) sorts faces by texture hue/lightness — the texture is used **only to label**, never for
   color — plus geometric rules in frame L (hairline, feet, collar), neighbor voting and island merging; iterate with
   `--no-render`. Pass: every covered pixel labeled, 0 mismatched pixels.
5. **Downsample and pack** (`impostor_post.py`; channel layout in its header). **Dilate every channel past the coverage
   edge** (default 6 px) or mipmaps halo. Coverage goes in a **separate file**: in the desert-island test scene alpha lived
   in the albedo, so the code-colored page still downloaded the scanned color image (and RGBA WebP may drop color under
   alpha = 0). Output is lossless WebP; shrink normals only near-lossless (`cwebp`/`sharp`) — lossy YUV 4:2:0 shifts
   them by tens of degrees.
6. **Shadow proxy** (`impostor_proxy.py`): the model's own mesh in frame L, welded at UV seams before decimation, about
   2–3k triangles. On the page: `colorWrite: false`, `castShadow` only.
7. **impostor.json** (`impostor_json.py`): view sets, card corners, pivot, view basis, near/far, channel and label
   conventions, proxy. `meters_per_px` keeps 9 decimals — 5 already shifted the card edge by 0.08 px at 128 px.
8. **Shader on the page:** rebuild each texel's 3D position from depth and relight with the scene's actual lights (sun,
   moon, sky hemisphere, ground bounce, point lights) and wetness. Region colors come from `scenewright-materials`, baked once at
   load into a mipmapped target (triplanar noise in meters; cause-driven masks such as sun bleaching, sweat, sand shared by
   color and roughness; folds and ridges from normal-map curvature). Disable reflections, sheen and highlights at the
   silhouette, or a bright rim appears. Fog must use the engine materials' formula — in the desert-island test scene a
   mismatch made the person look like a ghost in the rain.
9. **Verify:**
   - `impostor_verify.py` projects every vertex onto the card and reads back the delivered files. Pass: about 100 % of
     vertices inside coverage (1 px tolerance), bbox error ≤ 1 px, no vertex in front of the stored surface, all covered
     pixels labeled.
   - `work/<name>_preview.png` shows the channels and two test relights (right, left): the bright side must swap, or a
     normal sign is wrong.
   - Under the real scene camera, compare the card's silhouette with the actual model (desert-island test scene: 98 %
     match); this depends on the scene, so there is no template.
   - A/B against the full model in **the main shot and the closest shot** (SSIM, per-region ΔE, brightness), then a blind
     critic. Set the default only after the user's feedback.

## 3b. Molds for large objects in wide scenes (old trunks, rock outcrops)

From the realistic forest-flight test scene: two CC-BY tree-base scans used as molds, keeping only shape and vertex
colors, with the upper trunk and canopy continued in code. *Why a mold:* over two rounds the critic flagged repeated,
evenly spaced Y-shaped trunks, hemispherical rocks and rootless bases. When a scene moves to a realistic style, shape is
what's missing most, not shaders.
- **Weld duplicate vertices at UV seams before decimating** (as in §3 step 6): scans are split by UV island, and without
  welding the decimator tears holes.
- **Detect regions (moss, lichen) from the scan texture only to label them**, combined with ray AO and height, written to
  vertex colors; drop UVs and textures. On the page the surface is generated in code from those labels (`scenewright-materials`).
- **Pick a single-trunk mold** when a code trunk must continue above it. The cut face of a multi-trunk mold can't be
  joined: the critic read it as a "treehouse", then a "dead stump". With only multi-trunk molds, keep the cut high enough
  to sit outside the frame, and use them sparingly.
- **Measure the camera corridor from the mold's real footprint** (radius per angle × height band, e.g. 48 angles ×
  0.25 m), not the trunk radius. Roots and rocks spread 4–6× the trunk radius.
- **Vary at placement:** rotation, mirroring, non-uniform scale (about 0.8–1.3) so one mold doesn't visibly repeat.

## 4. Limits to state up front

- Form 1 is correct only from the baked direction. The card receives no shadow-map shadows; only the proxy casts them.
- Detail printed into the scan texture (fine wrinkles, uneven fading, text, stubble) is lost unless it is in the shape;
  code recovers cause-driven fading and dirt, but close up it stays cleaner and more even.
- Skip fabric weave and pores when one texel is larger than a pixel in the closest shot.
- The template bakes mesh normals, not normal-map detail. Coverage is geometric: hair cards or leaves using alpha textures
  become solid sheets. Say so up front for such models, or switch to form 2.
- Still credit the model in CREDITS ("shape taken from ..."). The A/B/C1 license rules don't change.
