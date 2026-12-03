# 08 · Character control: code-built fox vs rigged 3D model

Walk a fox around a small courtyard and press buttons to make it act: walk, run, jump and land, raise the wrench to cast,
swing it at a training dummy, get hit, wave, bow, sit down. Motion style: **action anime** (snappy poses, held beats,
hit-stop, camera shake, swing trails, dust). The scene is an A/B test of two characters driven by **the same skeleton
layout, the same clip library, the same cloth and the same sounds**:

- **Code** (left): a fox **modeled by a script in Blender** (`tools/build_codefox.py`: skin-modifier body, metaball head,
  anime eyes painted in code, swept hair, garment shells, hard-surface wrench; no external asset), then rigged by the
  same tool as the model. It follows the proportions measured on the model (`tools/codefox.shape.json`, joint
  positions only) with its own design: silver fur, mustard turtleneck sweater, navy shorts, steel wrench. The built
  `assets/codefox/codefox.glb` is in the repo, so the page runs without Blender.
- **Model** (right): a free character downloaded from Sketchfab, whose original skeleton is **thrown away and rebuilt**
  by `tools/rig_character.py` from the mesh alone, as if it came unrigged. The author's rig was only used as an answer
  key to measure the rebuild.

Both wear a long knitted scarf simulated as cloth (Verlet strips colliding with the body, hair and tail), and the
hair, tail and ears follow as spring chains. Every sound is synthesized in Web Audio and fired by events placed on the
contact frames of the clips. Built with `scenewright-animation`, `scenewright-models`, `scenewright-lighting`, `scenewright-procedural`.
Review rounds: [CHANGELOG.md](CHANGELOG.md).

## Model

The model is **not in the repo** (its license does not allow redistribution). The code-made fox works without it.
To compare with the model:

1. Download **Bonfire Fox Revamped, VRChat & VRM Ready** by SkylarFox.VR (free, Sketchfab login needed):
   <https://sketchfab.com/3d-models/bonfire-fox-revamped-vrchat-vrm-ready-8e4b1aacb4da41e5a0ab236670023c77>.
   Choose the download that contains `source/Bonfire Fox Sketchfab.zip` (FBX + textures).
2. Put the zip in `assets/fox/` (git ignores that folder).
3. Install [Blender](https://www.blender.org/) 4.2 or newer and run `tools/build-model.sh` (about 30 s). It writes
   `assets/fox/fox.glb` and `assets/fox/skeleton.json`. Add `--compare` to also measure the rebuilt rig against the
   author's.

The same tools work on another humanoid character: copy `tools/fox.rig.json`, list its meshes and roles (body,
clothing, hair, tail, prop), and adjust the chains.

## How to run

```sh
python3 -m http.server 8000      # from this folder (ES modules: file:// does not work)
# open http://localhost:8000/index.html
```

- Move with W A S D or the arrow keys; run with the Run button or R (holding Shift inverts it); drag to turn the
  camera, wheel to zoom.
- Actions: Space jump, 1 cast, 2 strike (stand next to the dummy), 3 get hit, 4 wave (works while walking), 5 bow,
  6 sit / stand. The same buttons are on the screen.
- Top right: **Code / Model / A/B side by side**, and toggles: slow motion 0.25×, wind, skeleton, colliders, sound.
- URL: `?char=code|model|both`, `?hud=1` (fps, frame times, draw calls, foot slide, cloth penetration, IK error),
  `?slow=0.25`, `?q=low|med|high`, `?view=front|back|side|q34|close|high`, `?ui=0`, `?clay=1`.
- Scripted, reproducible runs: `?manual=1&demo=<idle|walk|run|turn|jump|runjump|cast|strike|hurt|wave|walkwave|bow|sit>`
  with `window.__renderAt(t)`; `window.__check()` returns errors and per-character motion metrics.

## Files

- `index.html` — page, HUD buttons, import map (Three.js r170 from a CDN).
- `js/anim-core.js` — pure math (tested in `tests/anim-core.test.mjs`): clip sampling (time-aware spline for cycles,
  eased pose-to-pose for actions), events, mirroring, two-bone IK, spring chains, Verlet cloth.
- `js/rig.js` — Three.js glue: poses in character space on any skeleton with standard names, animator (idle/walk/run
  blend with synced phase, one-shot actions with body masks and game-feel tracks, air and sit states), spring chains,
  arm and leg IK, prop frame / fist center / re-grip.
- `js/clips.js` — the clip library (shared by both characters). `js/character.js` — one character: pose, bank and lean,
  squash, prop-hand targets, two-hand grip, foot locking, springs, scarf, stride calibration, hit flash, metrics.
- `js/main.js` — loading (both characters through one path: rigged GLB + `skeleton.json`), control, camera with
  collision and shake, hit-stop, swing trails, dust, sparks, HUD, check API. `js/cloth.js` — the scarf.
  `js/audio.js` — sounds. `js/world.js` — courtyard, lights (physical units, `scenewright-lighting` helpers `js/light-units.js`,
  `js/lighting-rig.js`).
- `tools/` — Blender scripts: `build_codefox.py` (model the code-made fox), `prepare_model.py` (strip the rig, fix
  materials, decimate, scale to meters, put held props in the rest-pose hand), `rig_character.py` (landmarks from mesh
  slices or given, skeleton, skin weights, GLB + `skeleton.json`, comparison with a reference rig), `measure_shape.py`,
  `render_sheet.py` (posed test renders), `build-codefox.sh`, `build-model.sh`, configs `codefox.rig.json`,
  `fox.rig.json`, `fox.ref-map.json` (author bone names → standard names, only for `--compare`), `codefox.shape.json`.
- `assets/codefox/` — the code-made fox (`codefox.glb`, `skeleton.json`). `assets/fox/` — the downloaded model and its
  build (local only, git-ignored).

## Measurements (round 2)

- Rebuilt rig vs the author's: joints within 1–6 cm (hips 15 cm: the author puts the hips bone at the spine base, the
  rebuild at hip-joint height), dominant skin bone agrees on 69 % of vertices; 0 unweighted vertices, ≤ 4 influences.
- Wrench in the model's hand: placed from the author's pose, fingers closed by the author's grip retargeted (15 finger
  bones per hand, as in the author's rig; round 1–2 floated, then sat in an open hand).
- Model 375 k → 56 k triangles, 16 draw calls, 53 joints, GLB 2.7 MB. Code-made fox ~50 k triangles, GLB 2.0 MB
  (vertex colors + one 512² eye texture). Whole scene about 70 draw calls.
- Planted-foot slide with foot locking: ~0.02 m/s walking, ~0.18 m/s running (1.7 m/s from the clips alone at the
  faster anime speeds). Scarf: 0 NaN, 0–3 particles inside a collider per frame.
- fps: measured on the reviewer's laptop (the dev machine renders in software).

## Credits

- Model: "Bonfire Fox Revamped, VRChat & VRM Ready" by SkylarFox.VR, Sketchfab, Free Standard license; the author asks
  that it not be used commercially. Not redistributed here; rebuilt rig and decimation done by the tools in this folder.
- The code-made fox's proportions follow joint positions measured on that model (`tools/codefox.shape.json`); no mesh,
  texture or rig of it is included, and its design is its own.
- Code-made fox (modeling script and its output), clips, cloth, sounds, courtyard: this demo, MIT (see the repository
  license).
- Three.js r170 (MIT), loaded from jsDelivr.
