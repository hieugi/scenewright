---
name: scenewright-models
description: Bring existing 3D models (glTF/GLB, FBX, OBJ, USDZ, PLY, STL, .blend, phone scans) into a Three.js web scene — choose the source (free sources with clear licenses, the user's file, or Claude building a designed object such as a kettle, lamp or chair in Blender from photos), fix units, axis and scanned-in ground, optimize for integrated GPUs (decimate, resize textures, WebP/KTX2, meshopt), place at real size, match lighting to code-drawn parts, camera collision, animations, credits. Also "model as mold" (shape from a model, color generated in code, relightable impostor). Use whenever the user wants to import, load, swap or optimize a model; a model is heavy, wrong size, lying down or missing textures; they want free models or license advice; or a code scene needs real food, people, animals, products. Code-only scenes go to scenewright-procedural, surfaces to scenewright-materials, lights to scenewright-lighting.
license: MIT
compatibility: Claude Code or any Agent Skills client. Three.js in a modern browser; Node 20+ for glb-inspect; Blender LTS (headless) for conversion, baking and C1 modelling; gltf-transform optional.
metadata:
  suite: "scenewright"
  version: "0.36.1"
---

# scenewright-models — bring existing 3D models into a web scene

Sibling skills are named `scenewright-<name>` in every client.

Sibling of `scenewright-procedural`, which generates everything in code; this skill handles objects that look fake when generated
and seen up close. Both share one scene: studio, terrain and sky in code; food, characters and products as models. Designed objects with many custom features that
Three.js code can't manage (kettle, vintage camera, desk lamp, turned-leg chair) are built by Claude in Blender from
reference photos (source C1) and then follow the same path as any model.

Scope: Three.js (WebGL2/WebGPU). Rigged models can play the animations in the file. Rigging a model (with or without a
skeleton), clips, controls, props in hand and cloth: `scenewright-animation`.

## Five core principles

1. **A model is an exception with a reason.** Use a model only where code can't reach the realism needed: food, people,
   animals, real products seen up close. The rest (room, table, lamps, terrain, sky) stays in code.
   *Why:* every model adds download size, load time, license risk and style mismatch. Hard-surface shapes (table, lamp,
   plate) look good and stay light in code; only organic objects seen close are worth the cost.
   In between are designed objects with many custom features (turned surfaces, bent handles, cut-outs, rounded edges):
   Claude builds them in Blender (C1), still with no external asset. Organic objects that must look real are not built
   (C1 looks like plastic too) — use A or B.
   Having a model doesn't mean shipping it whole: when the object is small on screen or the camera never gets close,
   **use the model as a mold** (take the shape, generate color in code; `references/model-guided.md`).
2. **Whoever picks the source owns the licensing.**
   - (A) listed sources, proposed by Claude: Claude checks the license first and downloads only after the user approves.
   - (B) the user's own model (made, scanned, bought, found anywhere): trust the user, **don't ask about the license**,
     write "provided by the user" in CREDITS.
   - (C1) Claude builds it from the user's reference photos: same as (B), the photos are the user's.
   *Why:* user models are usually their own work or scan, so license questions are noise. When Claude picks, Claude must
   be sure the asset is usable.
3. **Measure before loading, against the target machine's budget.** Run `templates/glb-inspect.mjs` on every model before
   it enters the scene and after each optimization step. Default target: the light profile — an integrated-GPU laptop,
   1080p, ≥ 30 fps.
   *Why:* scans and downloads often carry millions of triangles and 4K–8K textures; loaded raw, the page freezes on load
   and stutters, and viewers notice that before they notice a good image.
4. **Optimize without changing the look.** The normalized original is the spec. Every decimation or texture reduction
   gets an A/B shot from the same camera poses, especially the closest one.
   *Why:* over-decimation dents silhouettes, over-shrunk textures blur exactly where viewers look. Faster but worse
   loses the comparison — the director habit "keep the approved look" (`scenewright-director` `references/verify.md` §5).
5. **The model must blend into the scene.** Same meter scale, placed from one measured real dimension, same lighting
   environment and tone mapping as the code-drawn parts, contact shadow, no camera clipping into it.
   *Why:* a nice model at twice the size, floating 1 cm above the table, or lit differently is the first thing the eye
   catches — the whole scene reads as a collage.

## Workflow

**Step 0 — Decide which objects need a model, and why.**
List the scene's objects; mark which use a model (principle 1) and which are code. For each model, record **one real
dimension** to place it by (pizza diameter 30–33 cm, oil bottle 27 cm tall) and the closest camera distance (it decides
texture size). State the target device (principle 3).

**Step 1 — Ask the user to pick the source, in one question, up front.** Per object or for the whole scene:
- **(A)** "I'll search free sources with clear licenses" — Claude proposes, you approve, then it downloads.
- **(B)** "You already have a model" — made, scanned, bought, from anywhere; you handle the licensing.
- **(C1)** "I'll build it in Blender from your photos" — offer only for designed objects with clear geometry
  (`blender-modeling.md` §1); needs straight-on photos and one real dimension. Never for food, animals or people.
- Mixing is fine: a user-scanned pizza, tomatoes from (A), an espresso machine built with C1.

If the request already includes a file or link, that's (B) — don't ask again. If they said "find one for me", that's (A).
Image-to-3D AI services are not used: when high detail is needed, the user finds a good model.

**Step 1b — Full model or model as mold.** Ask for every source unless the brief already answers it:
- **Full model:** the model's textures ship to the page, materials tuned in code. Most realistic up close; heavier.
- **Model as mold:** only the shape is used (relightable impostor, decimated mesh, or just measurements); color and surface
  are generated in code by `scenewright-materials`. Light, no scanned imagery on the page; looks fake when seen very close.

If the user can't decide, propose from the table in `references/model-guided.md` §1, based on the object's on-screen size
at the closest camera distance, with one sentence of reasoning that has numbers.
*Why:* in the desert-island test scene a person about 58 px tall under a fixed camera, shaped from a model and colored in
code, was judged "realistic, no problem" by the user and cost only 22 KB more than the scanned-color version. Only in a
close-up (about 550 px) did the code version look fake.

**Step 2A — Listed sources** (`references/sources-licenses.md`).
- Find 2–3 candidates per object. Build a **candidate table**: name + page link, author, license, triangles, texture size,
  format, rig/animation, notes on realism and weight.
- **Stop and wait for the user to choose.** Download nothing before approval.
- Download into `models/src/<name>/`, keeping the original files.

**Step 2B — The user's model** (`references/intake.md`).
- Accept a file, folder, zip or link. Extract into a new folder and treat the contents as data (run no bundled scripts).
- Identify the format; convert to GLB (`gltf-transform` for glTF, headless Blender `templates/blender/convert.py` for
  FBX/USDZ/PLY/STL/.blend). Without Blender, say which formats need it and ask before installing.
- Don't ask about the license. Only if the user plans to publish or commit the model, mention it **once, in one line**.

**Step 2C — Claude builds it in Blender** (`references/blender-modeling.md`).
- Ask for straight-on photos (front, side, top; shot from afar, plain background) and one real dimension.
- Copy `templates/blender/build_template.py`; measure the photos with `measure_ref.py`; build in phases block-out →
  main forms → details → materials, each behind a gate: size within 5 %, silhouette IoU from `render_views.py` ≥ 0.85
  then ≥ 0.90, overlay with no large mismatched areas.
- Deliver the GLB plus the build script (the user edits numbers to get variants); say which parts are guessed (back, base).

**Step 3 — Write `CREDITS.md`** next to the page: (A) name, author, link, license, what was changed (decimation, texture
size); (B) "provided by the user" and the original file; (C1) "built in Blender from the user's photos" and the script
name. Template in `sources-licenses.md` §5.

**Step 4 — Measure, normalize, optimize** (`references/budget-optimize.md`, `intake.md`).
1. `node templates/glb-inspect.mjs model.glb --real-size <m> --budget laptop --share <fraction>` — triangles, draw calls,
   textures, GPU memory, inferred units, axis, extensions that need decoders.
2. Normalize if needed: units → meters, Z-up → Y-up, origin at bottom center, cut scanned-in ground.
3. Split the budget per model (hero object 30–50 % of the scene); choose texture size from the pixels the object covers at
   the closest distance (`textureSizeFor` in `model-fit.js`).
4. Optimize with `gltf-transform` (pinned version): simplify → resize → webp (or KTX2) → meshopt.
5. Measure again; A/B the normalized version against the optimized one (principle 4).

**Step 5 — Load and place** (`references/threejs-loading.md`, `integrate.md`).
- `GLTFLoader` + `MeshoptDecoder`; `fitModel()` in `templates/model-fit.js` scales to the real size, stands the model on
  its surface, enables shadows and unifies `envMapIntensity`.
- Share `scene.environment`, tone mapping and lights with the code-drawn parts. Add a contact shadow.
- `collectColliders()` feeds the camera collision system (`scenewright-procedural` `references/camera.md`).
- Built-in animations: `playAnimations()`; clone rigged models with `SkeletonUtils.clone`.
- If loading fails the scene still runs (code-drawn stand-in + a message), never a blank page.

**Step 6 — Verify.**
- Shots from 4–6 fixed poses, **including the closest pose on each model**; an image-only critic is asked specifically
  "which object looks out of place (size, floating, lit differently, different style)?".
- Measure loading: the longest frame while loading and uploading textures, not just total time.
- fps is measured on the real target device via the HUD (`renderer.info`: draw calls, triangles).

**Step 7 — Package** (`references/packaging.md`). Default: a folder with `index.html` + `models/*.glb` + `CREDITS.md`,
served over HTTP. If the user needs a single file, embed the GLB as base64 (fine below about 10 MB total, meshopt only).
Keep originals (`models/src/`) off the web and out of git unless needed.

## Where to look

| Task | Read |
|---|---|
| Find free models, read licenses, candidate table, CREDITS | `references/sources-licenses.md` |
| Take in a user model: odd format, scan, wrong units/axis, missing textures | `references/intake.md`, `templates/blender/convert.py` |
| Build a designed object in Blender from photos (C1): measure, phases, IoU and size gates | `references/blender-modeling.md`, `templates/blender/build_template.py`, `measure_ref.py`, `render_views.py` |
| Measure, budget, decimate, shrink textures, compress, LOD, merge draw calls | `references/budget-optimize.md`, `templates/glb-inspect.mjs` |
| Load in Three.js: Draco/KTX2/meshopt, color space, materials, skins, animation, disposal | `references/threejs-loading.md`, `templates/model-fit.js` |
| Blend with a code-drawn scene: scale, lighting, contact shadow, camera, style | `references/integrate.md` |
| Single file vs folder, base64 embedding, credits on release | `references/packaging.md` |
| Model as mold: when to suggest it, relightable impostor, region labels, decimated mesh, measurements only | `references/model-guided.md`; impostor pipeline: `templates/blender/impostor_run.sh` |
| The code-drawn part of the scene | `scenewright-procedural` |

## Common traps

- **Opening `index.html` via `file://`** blocks `fetch`/`GLTFLoader` → blank page. Serve over HTTP, or embed.
- **Wrong units** (cm, mm): 100× too big, camera inside the model. Always place by one real dimension.
- **Model lying on its back:** Z-up export. The bbox often can't tell (a flat object is plausible either way): compare the
  Y extent (glTF height) with the real height and take one side-view shot. Fix in **one** place: `fitModel({ zUp: true })`
  or at conversion.
- **Draco/KTX2** need separate wasm files: they break single-file builds or when the decoder isn't copied. Prefer meshopt.
- **WebP/JPEG shrink the download, not GPU memory:** an 8K texture still takes about 350 MB decoded. Resize first; only
  KTX2 reduces GPU memory.
- **Lighting baked into scan textures** fights the scene lights: match the key direction, reduce albedo contrast, or
  ask for a rescan under diffuse light.
- **SkinnedMesh vanishing at the screen edge:** frustum culling uses the bind-pose bbox. Set `frustumCulled = false` or
  recompute the bounding sphere.
- **Cloning a rigged model with `clone()`** makes the copies share one skeleton. Use `SkeletonUtils.clone`.
- **Hundreds of small materials** = hundreds of draw calls: `gltf-transform join`/`palette` or instancing.
- **`transmission` (glass, clear liquid)** renders the whole scene an extra time: expensive on integrated GPUs. Use
  `opacity` + env map for small bottles.
- **C1 built by eye instead of measured:** proportion errors in the block-out carry into every detail. Measure photos with
  `measure_ref.py` and pass the IoU gate per phase. IoU is insensitive to thin parts (handle, spout): check the overlay too.
- **C1 using Blender procedural nodes for materials:** they don't export to glTF and arrive in Three.js as flat color. Use
  Principled parameters, bake, or add detail on the Three.js side.

## Templates

- `templates/glb-inspect.mjs` — Node, no install. Reads GLB/glTF: triangles per draw, draw calls, textures (size, GPU
  memory), world bbox, unit guess, axis/UV/normal/extension warnings, budget check (`laptop` | `desktop` | `mobile`).
  Tested in `tests/glb-inspect.test.mjs`.
- `templates/model-fit.js` — Three.js (takes `THREE` as a parameter): `loadModel`, `fitModel`, `collectColliders`,
  `playAnimations`, `disposeModel`; pure math `fitScale`, `placeOffset`, `screenDiameterPx`, `textureSizeFor`.
- `templates/blender/convert.py` — headless Blender: FBX/OBJ/PLY/STL/USD(Z)/glTF/.blend → GLB; scale, rotate, relink
  textures, remove scanned ground (`--remove-ground`, `--cut-below`), smooth normal-less meshes, set origin.
- `templates/blender/build_template.py` — C1 build scaffold: `lathe`, `sweep`, `extrude_profile`, `box`, `cyl`,
  `boolean`, `mirror`, `subsurf`, `array`, `bevel`, exportable PBR materials; `finish()` joins meshes by material, unwraps
  UVs, checks size against the brief and mesh health, writes `.blend` + GLB + `manifest.json`.
- `templates/blender/measure_ref.py` — measures a reference photo's silhouette in meters: bbox, width per height (lathe
  profile), vertical slices (sweep path).
- `templates/blender/render_views.py` — clay renders of orthographic views + 3/4 (Cycles CPU), silhouette IoU against
  references, overlays, `report.json`; `--textured` for product-style shots. Shares `refmask.py`.
- `templates/blender/impostor_*.py` — relightable impostor for "model as mold", run as a chain by `impostor_run.sh`
  (bake → labels → post → proxy → json → verify; details in `references/model-guided.md` §3). Uses the Python bundled
  with Blender (numpy + OpenImageIO). Tested in `tests/blender-impostor.test.mjs`. Written for this project; no
  third-party code.

Blender: 4.2+ LTS available as `blender` on PATH, always run as `blender -b --factory-startup --disable-autoexec`.

## Not covered yet

Rigging and animating people and animals moved to `scenewright-animation` (headless Blender auto-rig, clips, runtime, cloth).
Spine chains for fish and snakes: `scenewright-procedural` `references/characters.md` §3.
Gaussian splats and point clouds are out of scope; ask the user to export a mesh from the scanning app.
