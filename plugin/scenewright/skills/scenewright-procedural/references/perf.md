# Performance, quality tiers, page loading (mesh scenes)

Read this when: a mesh scene must run fast: allocation, culling, LOD, dynamic resolution, tiers, loading, shader warm-up, WebGL2 timers, big static worlds, instance pools.

Reference numbers (abyssal-garden): ~180 fps at 2560×1440 on a high-end desktop GPU with a GPU target ≤ 11 ms; ~20 fps at
670×372 on a budget phone at the Low tier.

Contents (section numbers are stable; moved sections keep their numbers: §9–14 in `perf-scale.md`)
1. No allocation in the frame loop
2. Grid-cell culling
3. LOD and fades
4. Dynamic resolution
5. Quality tiers and self-recovery
6. Page loading
7. Mesh merging, instancing, measuring
8. Single-file packaging

## 1. No allocation in the frame loop

- Per-frame state in **one preallocated `Float64Array`** with named indices (`F[CX]`, `F[YAW]`...); uniforms in
  preallocated `Float32Array`s via `queue.writeBuffer`.
- Pass descriptors, bind groups and submit arrays built on resize and **reused**; each frame only swaps the final `view`.
- No closures, `map`, `forEach`, template strings or temp arrays in `render()`. Why: no GC, no random 5–20 ms late frames.

**A subsystem must never kill the frame loop.** In the daisy-field demo a NaN in the bee audio made `setTargetAtTime`
throw before `requestAnimationFrame`, freezing the scene. Prevention:
- **Schedule the next frame first** (`requestAnimationFrame(frame)` as the first line).
- **Wrap each subsystem** (audio, creatures, HUD) in its own `try/catch`: log the first error once, count, and disable
  only that subsystem on repeats.
- **Stop NaN at the source:** zero distances or lengths (`max(d, 1e-6)`), just-spawned velocities, `dt = 0` on the first
  frame or after a hidden tab.
- **Verify with a 60–120 s run** with creatures and camera motion, counting page errors; short runs miss rare errors.

## 2. Grid-cell culling

- 16×16 XZ grid of 24 m cells; **every instance buffer sorted by cell** with `start[cell]` and height range
  `lo[cell]`/`hi[cell]`. Terrain indices reordered the same way.
- Each frame walk rows near to far, testing min/max distance and cell AABB against the frustum (dot products with camera
  axes).
- Adjacent visible cells **merge into one draw** (contiguous range): few draw calls for millions of instances.

## 3. LOD and fades

- **One shader, several pipelines via `override` constants:** leaves 9 vertex rows at 0–24 m, 5 at 24–58 m, 3 at 58–150 m
  (half-density buffer, ×1.5 wider). Rocks detailed < 40 m, coarse to 150 m; pebbles < 30 m.
- **Fade, never hard-cut:** small objects scale to 0 over `0.7*maxD .. maxD`; leaves shrink width to 0.
- Every distance threshold × `det` (dynamic draw-distance factor), except terrain.
- **Choose a level by the error it shows in pixels, not by metres:** `errorPx = worldError × focalPx / depth`, with
  `focalPx = 0.5 × viewportHeight / tan(fovY / 2)` and `worldError` the size of the detail the coarser level drops
  (about 2.4 % of a tree's height in the source study); switch when `errorPx` falls under ~1–2 px. *Why:* metre
  thresholds are tuned for one FOV and one screen, and pop on a narrower lens or a 4K display; the pixel rule moves with
  both. Apply **the same wind and bend** to both levels in the same canonical space, or crowns jump at the switch; review
  with a slow forward move through the boundary (shader-skills, Gökay Aydoğan, MIT,
  https://github.com/gokayfem/shader-skills, `forest-lod-temporal.md`).
- Three.js instanced props with near/far levels: complementary dithered cross-fade and per-instance pools, `perf-scale.md` §13.

## 4. Dynamic resolution

For full-screen raymarched scenes (clouds, fog, sky), tiers start low and step up, and steps are cut before pixels: see
`raymarch.md` §4. Below is abyssal's approach for mesh scenes.

When slow, in order: 1) reduce pixels to the middle level; 2) reduce draw distance (`det`, min 0.4); 3) reduce the
remaining pixels. When fast, reverse.

- **With GPU timestamps** (`timestamp-query`): keep GPU time in 9.8–13.6 ms, target `k = 11.7/gpuMs`, reading through 6
  rotating mapped buffers so you never wait.
- **Without:** mean frame > 17.6 ms for two periods → reduce; < 12.5 ms → increase; at refresh rate probe ×1.17
  occasionally, doubling the wait after each failure.
- Clamp each change to [0.5, 1.7]; let a resize settle before measuring.
- **Pixel budget for low-res styles** (isometric tower-defense case study): size the internal target from a pixel
  budget (texel ≥ 2 device px, about 690 k pixels, about 620 rows) rather than from DPR, step quality by 0.15 between
  0.55 and 1, and **double the wait before stepping back up** after each drop (12 s, 24 s, … up to 480 s) so the
  resolution does not oscillate; drop the shadow-map size as a last step.
- **"Futile" check without timestamps:** if two drops in a row each gained < 1 ms of mean frame time, the page is
  CPU-bound: restore the start scale and hold it ~30 checks. *Why:* otherwise it slides to the floor and looks worse for
  nothing (pencil action-RPG case study).
- **Depth-aware upscale of a low-res buffer:** bilinear over the 4 nearest texels, but replace any neighbour whose depth
  differs > ~4 % from the nearest sample with that sample. *Why:* plain bilinear blends foreground into background and
  leaves halos on every silhouette; nearest alone stair-steps.
- **Tune behind the menu** (scene rendered CSS-blurred, measured every 0.4 s) and save resolution and `det` to
  `localStorage`.
- **Dynamic resolution must not make the scene "breathe".**
  - Everything tied to pixel size (texture LOD, line width, detail density, anti-alias fade thresholds) is computed from the
    *display* resolution, not the render resolution.
  - Change resolution rarely: abyssal changes at most once per second, with hysteresis between 9.8 and 13.6 ms.
  - Why: in the sky-flight demo, cirrus LOD computed from render resolution with changes every 0.5 s made the clouds
    "stretch constantly".
- **Quality floor:** cut march steps → draw distance → pixels, never below ~0.5× for scenes with clouds or fog.
- **Mesh scenes in Three.js without timestamps (light profile):** start at render scale 1.0, check every 2 s during the
  first ~16 s (skip the first 3 s of shader compiles), step down 1.0 → 0.85 → 0.72 → 0.6 while the mean frame is over
  ~34 ms, step up only on a fast high-DPI screen, then lock. One step at a time with the frame buffer cleared between
  checks; the HUD shows the chosen scale. A single "if slow, drop to 0.75" check either overshoots or does too little.

## 5. Quality tiers and self-recovery

Pick a tier before generating anything: `LV` 0 = High, 1 = Medium, 2 = Low.
- First run: phone with ≥ 8 GB → Medium; other phones → Low; computers ≤ 4 GB → Low; otherwise High.
- Each tier is **the same world with fewer things**:
  - leaves, light specks, pebbles: keep 1/2 or 1/4 (in scatter order, so still reproducible; leaves widened to compensate);
  - shadow 2048 instead of 4096; small objects cast no shadow;
  - Low drops MSAA, uses coarser meshes, anisotropic filtering 1, god rays at 12 steps instead of 34, 1-tap shadow.
- **Self-recovery:**
  - set `localStorage.load = 1` before generating the world, clear it after 15 s of stable running (and on page leave);
  - if the flag is still set on the next open, the last run crashed: drop one tier;
  - `device.lost` (out of memory or GPU timeout) also drops one tier and reloads.
- Harbor FPS: lowers baked texture resolution per tier; `stats()` returns `textureMB` and `genMs`.

## 6. Page loading

- `say(message, toFraction, ms)` drives the bar with the **Web Animations API** (`element.animate` on `transform`), so
  the compositor animates while JS is busy. Await `animation.ready` before heavy work or it never starts.
- Plain-word stages: Compiling shaders → Building seabed → Carving canyons → Growing kelp → Placing objects → Lighting up.
- GPU work (density fields, bakes) on the GPU; CPU work (Surface Nets, scattering) between stages, or in a Worker.
- **Free after upload:** once the GPU has its copy, set temporary generation arrays (density field, instance lists,
  ~300–500 MB) to `null`/`0`.
- Render the first frame and `await queue.onSubmittedWorkDone()` before revealing the scene: pipelines compile on first use
  and hitch.

## 7. Mesh merging, instancing, measuring

- Small meshes share **one vertex + one index buffer** (`baseVertex`/`firstIndex`); solids share one pipeline, material by
  `matId` per instance.
- Three.js: `mergeGeometries` per material; `InstancedMesh` for rain, particles, repeated objects.
- `renderer.info` counts triangles by **instances drawn**, including instances the vertex shader scaled to 0 or culled per
  vertex. To lower the count, lower the instance count or per-cell visible distance. *Why:* in the realistic forest-flight
  test scene, shrinking in the shader did not lower the count, and the GPU still processed those vertices.
- **Find the expensive part before optimizing:** time one frame (read back one pixel to force completion) with each
  system switched off by URL (`?sea=0`, `?shadows=0`...) and at two render scales; the difference between scales is the
  pixel cost, the rest is geometry. On a software renderer this only ranks costs, it is not fps. *Why:* in the
  desert-island demo the sea was ~85 % of the frame; its fan mesh spent a quarter of its rings beyond the fog
  distance (cut: same rings up to 2.5 km, 6 coarse rings beyond), its fragment shader computed the fog colour per
  pixel (moved to the vertex shader) and evaluated moon and fire glints when there was no moon or fire (uniform
  branches), with no visible change.
- Measure with GPU timestamps (first pass start to last pass end) along a scripted flight: mean, p99, max. A key-toggled
  HUD shows fps, worst frame, late frames, GPU ms, resolution. WebGL2 has per-pass timers too: `perf-scale.md` §10.

## 8. Single-file packaging

- Readable modules (`src/*.js`), concatenated by esbuild into an `async` IIFE that shows startup errors on screen.
- **Minify WGSL** in `/*wgsl*/`-tagged template literals (strip comments and whitespace), minify JS and CSS, inline into
  `template.html`.
- Build modes: minified (`index.html`), readable (debug), dev (fly and benchmark tools, not shipped).
- Print size and gzip size after each build. the harbor FPS is 1.6 MB mostly from bundling Three.js; abyssal is 96 KB with no
  engine.
