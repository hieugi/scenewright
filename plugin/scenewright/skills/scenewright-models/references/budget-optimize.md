# Measuring, budgets and optimizing models

Read this when: you measure or cut a model's cost: budgets, decimation, texture size, compression, LOD, merging draw calls, shader warm-up.

Contents
1. Starting budgets
2. Measuring with glb-inspect
3. Decimation
4. Textures
5. Mesh compression: meshopt or Draco
6. Draw calls
7. LOD
8. Loading without freezes
9. A/B to keep the look

Tools: `templates/glb-inspect.mjs` (no install) and the glTF-Transform CLI, **pinned**:

```bash
G="npx -y @gltf-transform/cli@4.5.1"   # tested with 4.5.1; on other versions check option names with --help
```

---

## 1. Starting budgets

For the **whole scene** (models + code parts) at 1080p, ≥ 30 fps. Starting points; adjust to fps measured on the device.

| `--budget` | Triangles | Draw calls | Max texture edge | GPU texture memory | Total download |
|---|---|---|---|---|---|
| `laptop` (integrated-GPU laptop, light profile, default) | 500k | 200 | 2048 | 256 MB | 30 MB |
| `mobile` | 150k | 100 | 1024 | 96 MB | 10 MB |
| `desktop` (discrete GPU) | 3M | 1000 | 4096 | 1 GB | 100 MB |

Split before optimizing and pass each model's share as `--share`: hero seen close 30–50 %, each prop 3–10 %, at least
30 % left for code parts, shadows and post. Repeated models count **per draw** (`glb-inspect` does this).

## 2. Measuring with glb-inspect

```bash
node templates/glb-inspect.mjs models/src/pizza/pizza.glb --real-size 0.33 --budget laptop --share 0.4
node templates/glb-inspect.mjs ... --json      # for scripts / before-after comparison
```

It reports triangles and the heaviest meshes, per-texture size, format and **GPU memory** (decoded + mipmaps ≈
edge² × 4 × 1.33 bytes; KTX2 ≈ edge² × 1.33), the unit match against `--real-size`, required extensions (§5) and warnings
(Z axis, missing UVs/normals/`.bin`/textures). Exit code 1 when any row is **OVER** (> 1.5× budget).

Texture size follows the pixels the object covers at the closest camera distance (`model-fit.js`):

```js
const px = screenDiameterPx(0.165 /* pizza radius */, 0.35 /* closest distance */, 45, 1080);
textureSizeFor(px); // → 2048: a texture larger than the pixels it's drawn into is wasted memory
```

## 3. Decimation

```bash
$G weld in.glb a.glb                                    # merge duplicate vertices — required before simplify
$G simplify a.glb b.glb --ratio 0.25 --error 0.005      # meshoptimizer
```

- `--ratio` is the **target**, `--error` the **limit** (fraction of mesh radius); simplification stops at the limit. On
  DamagedHelmet (15.4k triangles, already tidy), `--ratio 0.1`:

  | `--error` | Triangles left |
  |---|---|
  | 0.001 | 12.4k (80 %) |
  | 0.005 | 5.9k (38 %) |
  | 0.01 | 4.5k (29 %) |
  | 0.03 | 3.6k (23 %) |

  Dense scans reduce much further at the same error.
- Error by on-screen size: hero seen close 0.001–0.005; distant props 0.01–0.03.
- Silhouettes show errors first: A/B at the closest pose against dark and light backgrounds.
- `--lock-border true` when pieces share edges (avoids cracks).
- Skinned meshes keep their weights, but check a frame sequence — joints distort first.

## 4. Textures

```bash
$G resize in.glb a.glb --width 2048 --height 2048       # max edge, keeps aspect
$G webp a.glb b.glb                                     # about 2–5× smaller files than JPEG/PNG
```

- **WebP/JPEG/PNG shrink only the download.** Decoded RGBA on the GPU: 8K ≈ 350 MB, 4K ≈ 85 MB, 2K ≈ 21 MB, 1K ≈ 5 MB
  (with mipmaps). Only **resizing** cuts GPU memory.
- **KTX2 (Basis)** stays compressed on the GPU (about 1/4): needs `toktx` at build time (`$G uastc` for normal maps,
  `$G etc1s` for color) and `KTX2Loader` + a separate wasm transcoder at runtime. Worth it when textures still exceed the
  memory budget after resizing, or for phones.
- Roughness, AO and metalness usually take one size step below color and normal unnoticed.
- Don't over-compress normal maps (blotchy surfaces); check under raking light.

## 5. Mesh compression: meshopt or Draco

```bash
$G meshopt a.glb out.glb                                # EXT_meshopt_compression (+ quantization)
```

| | meshopt | Draco |
|---|---|---|
| Browser decoding | `MeshoptDecoder`, wasm **embedded** | `DRACOLoader` + **separate** wasm and JS |
| Single HTML file | Yes | Hard |
| Compression | Good (better with gzip/brotli) | Best for static meshes |
| Animation, morphs | Yes | Meshes only |

→ **Default to meshopt**; Draco only when the file already uses it and no single file is needed. The warning
`quantize: Skipping TEXCOORD_0; out of [0,1] range` is normal (tiling UVs stay float).

Once settings are known from step-by-step trials, one command does it all:

```bash
$G optimize in.glb out.glb --compress meshopt --texture-compress webp --texture-size 2048 \
  --simplify-ratio 0.5 --simplify-error 0.002
```

Measured: DamagedHelmet 3.77 MB → 520 KB, 15.4k → 12.4k triangles, 5 textures 2048 JPEG → 1024 WebP, GPU memory
106 → 27 MB, 1.8 s (`--texture-size 1024 --simplify-ratio 0.5 --simplify-error 0.001`).

## 6. Draw calls

Each (mesh, material) pair is a draw call; bought or multi-part models can have hundreds.
- `$G join` merges meshes sharing a material (static objects); `$G flatten` first when the node tree is deep.
- `$G palette` merges flat-color-only materials into one material + palette texture.
- `$G instance` turns reused meshes into GPU instancing; in the scene, many copies → `InstancedMesh` (`threejs-loading.md`).
- Many different props or vehicles: one shared material with a per-vertex part id (`scenewright-procedural` `geometry.md` §6b).
- Count draws per pass: shadow passes often double them (`scenewright-procedural` `perf-scale.md` §10).

## 7. LOD

Only when a model is seen at very different distances (wide scenes, distant copies); a studio needs one level.
- 2–3 levels by `simplify` with rising `--error` (0.002 → 0.01 → 0.03), same or smaller textures.
- `THREE.LOD` `addLevel(mesh, distance)`, switching by on-screen size (`screenDiameterPx`) with hysteresis.
- Many instanced copies at two levels: one pool per level with a dithered cross-fade instead of `THREE.LOD`
  (`scenewright-procedural` `perf-scale.md` §13, `templates/pool.js`).
- The farthest level of a small object can be a code-drawn shape of the same color — cheaper than any model.

## 8. Loading without freezes

Viewers perceive stutter from the **longest frame while loading**, not total time (a lesson from the procedural test
scenes).
- Code parts first, models after (placeholder or stand-in); the page never sits blank.
- `renderer.compileAsync(scene, camera)` before the model's first frame, so shaders compile behind the loading screen.
  It only covers what is visible now: mirror and unshadowed variants, post passes and night-only or mode-only objects
  compile on first use and hitch for 0.2–6 s on integrated GPUs; warm every variant per `scenewright-procedural` `perf-scale.md` §9.
- Texture upload is synchronous: shrinking textures is the best cure for hitches. Add several models one per frame.
  Large streamed geometry (city tiles, terrain chunks): pre-upload one buffer per frame before it is shown
  (`scenewright-procedural` `perf-scale.md` §12).
- Record the longest loading frame and time-to-complete in NOTES with fps.

## 9. A/B to keep the look

The normalized version (before decimation and texture reduction) is the reference.
1. Shoot it from fixed poses, **including the closest pose** and one raking-light pose; repeat after each step
   (simplify, resize, webp, meshopt) and compare side by side: silhouettes, close texture detail, gloss, normal maps.
2. Back off any step that makes a visible difference (smaller error, one texture size up), even within budget.
3. Write "before → after" (triangles, file MB, GPU MB) and the A/B verdict in NOTES.
