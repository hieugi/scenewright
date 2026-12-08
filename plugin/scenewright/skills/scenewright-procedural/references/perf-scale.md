# Performance at scale: warm-up, GPU timing, streaming, pools, hidden costs

Read this when: shaders hitch on first use, you need per-pass GPU time on WebGL2, heavy work must spread over frames, a big static world streams in tiles, instance pools and LOD cross-fades, or something costs time silently (shader backgrounds, components, many canvases).

Split from `perf.md` (same section numbers; the other sections are there).

Contents
9. Shader warm-up: every variant, before the first frame
10. Measuring on WebGL2: per-pass GPU time, ablation flags
11. Spreading heavy work over frames
12. Big static worlds: tiles, super-tiles, streaming without hitches
13. Instance pools and dithered LOD cross-fades (`templates/pool.js`)
14. Silent costs and pixel-size bugs (shader backgrounds, components, many canvases)

The light profile (integrated-GPU laptop, WebGL2) is the baseline for §9–13; each item says what changes for showcase.

---

## 9. Shader warm-up: every variant, before the first frame

A program compiles and links the first time something draws with it. On integrated GPUs and ANGLE (Chrome on Windows)
one link can take 0.2–6 s, so a scene that "runs fine" freezes the first time a reflection, a night lamp or a shadow
variant appears.
- **Compile everything that will ever draw**, behind the loading screen: `renderer.compileAsync(scene, camera)` covers
  only what is in the scene graph now and only the variants of the current state. Also compile, into a 1×1 HalfFloat
  render target:
  - the unshadowed / mirrored variants (a reflection or mirror pass renders the same meshes with other defines);
  - every full-screen post pass (render each once into the dummy target);
  - objects that are only visible at night, in rain or in a mode: add them visible-but-off-screen for the first frames
    (or draw them ~4 s into a dummy target), then hide them. Hiding by `visible = false` means "never compiled".
- **Parallel linking:** with `KHR_parallel_shader_compile` the driver links on its own threads; poll completion every
  ~60 ms and drive the loading bar from it instead of blocking the main thread.
- **Things added later** (streamed tiles, spawned props): compile at most ~4 programs or ~2 ms per frame, only after the
  previous batch has finished linking.
- Verify: the HUD's "longest frame" during the first minute, with every mode toggled once (`?tod=night`, rain...). A
  first-use hitch over 100 ms means a variant was missed.

*Why:* a browser city game case study records freezes of 0.2–6 s per first-time variant (night-only meshes, a water
mirror pass, post passes) and added this full warm-up to remove them. `compileAsync` alone (the older advice in
`scenewright-models` `budget-optimize.md` §8) covers only the visible state.

## 10. Measuring on WebGL2: per-pass GPU time, ablation flags

- **Per-pass GPU timer:** `EXT_disjoint_timer_query_webgl2` gives `TIME_ELAPSED_EXT` queries. Wrap each named pass
  (shadow, opaque, transparent, post...) in `beginQuery`/`endQuery` from a **pool** of query objects; read results a few
  frames later with `QUERY_RESULT_AVAILABLE` (never wait); **drop every result of a frame** where
  `GPU_DISJOINT_EXT` is true; show the per-pass average ms in the HUD under `?prof=1`. Count draw calls and triangles per
  pass from `renderer.info` the same way (shadow passes often hold half the draws).
- The extension is **often missing** (Firefox, Safari, some drivers hide it for security): fall back to frame time and the
  two-scale method in `perf.md` §7. Never make the page depend on it.
- **Ablation by URL:** besides `?<part>=0` (`perf.md` §7) and `?q=` tiers, accept `?qset=key:val,key:val` that overrides single fields
  of the tier table (`?qset=shadowSize:1024,aoRes:0.5`). Every optimisation ships with its own **off flag**
  (`?nowarm`, `?nobatch`, `?nof2b`...) so an A/B can show "no visible change" and a regression can be bisected on the
  user's laptop without a rebuild.
- **Report the counts with every screenshot:** `__check().info.render = { calls, triangles, programs }` (programs =
  `renderer.info.programs.length`); `scenewright-director` `scripts/shot.mjs` writes it next to the images, so a review can see a
  jump in draws or programs without opening the code.

**Before cutting detail, change one thing and read the answer** (shader-skills, Gökay Aydoğan, MIT,
https://github.com/gokayfem/shader-skills, `frame-budgets.md`):

| Symptom | Change only | Reading |
|---|---|---|
| Slow when looking into cloud, fog or shafts | Render size, same shot and steps | Time falls about as fast as pixel count: cost per pixel, so lower that pass's resolution, not the whole image (there: 2.78× pixels made clouds 2.7× slower, a wreck only 1.7×) |
| Slow when turning toward dense plants, even at low resolution | Nothing; count draws, instances, triangles on the same turn | Many draws: batching. Many tiny triangles: LOD. Any dropped work makes the comparison void |
| First visit hitches, repeat visits are smooth | Replay the same path cold | Streaming or upload, not drawing (§11–12); a shader change cannot fix it |
| Hitch when an effect starts | Capture that frame | Allocation or program compile; warm it before a predictable burst (§9) |
| GPU time fits, frames still late | CPU update and submission alone | Per-frame CPU work (`perf.md` §1, §14 here) or a `readPixels` the frame waits on |

Record median and p95 frame time, actual render size and tier with each number; one still fps reading hides both
view-dependent cost and hitches.

*Why:* fps alone says "slow", not "which pass". Per-pass timers plus off flags name the pass to fix (shadows, AO,
post...), and the fix then comes from §11–13 or `scenewright-lighting` `shadows.md` instead of a blind global cut.

## 11. Spreading heavy work over frames

A light-profile frame has ~33 ms; any single job over ~8 ms shows as a hitch. Split periodic heavy jobs:
- **Environment re-bake** (time of day, weather blends): render the env cube **one face per frame**, run PMREM on the 7th
  frame, swap. A blend of ~2.5 s re-bakes several times without a hitch. Details: `scenewright-lighting` `sky-sun.md` §5.
- **Shadow cascades:** update far cascades less often (staggered so two never update in the same frame), size them
  from a fixed maximum FOV so FOV kicks don't shimmer: `scenewright-lighting` `shadows.md`.
- **Reflections / mirrors:** render only when the reflecting surface is in the frustum, at half resolution, and skip it
  beyond a distance (one case study: 32 m from the wall).
- **CPU rebuilds** (instance repacks §13, crowd spawns, tile builds §12): a per-frame budget (count or ms), the rest waits
  for the next frame; nothing is required to finish in the frame it was requested.
- Light vs showcase: the same schedule; showcase may shorten periods (every cascade every frame), never merge jobs back
  into one frame.

## 12. Big static worlds: tiles, super-tiles, streaming without hitches

For a city, a forest or a terrain far larger than the view (light profile: thousands of objects, ~200 draws).
- **Tiles of ~256 m** built in a fixed order from the seed. Each tile emits, **in the same build pass**, a near version
  (full detail) and a far version (bare masses, no windows or small props): one generator, so they always match.
- **Near/far switch with hysteresis** (near → far beyond `D + 40 m`, back below `D`; `templates/pool.js`
  `lodHysteresis`); dissolve detail meshes over a band before hiding them (§13), never pop.
- **Super-tiles:** merge 2×2 tiles into one geometry; each tile stays its own `Mesh` drawing an index **sub-range of the
  shared buffers** (`geometry.setDrawRange` / groups), so splitting costs no memory. When all four tiles want the same state
  (visible, same LOD, same shadow flag) draw the super-tile in one call; otherwise draw tiles separately.
- **Shadows by distance:** only tiles within ~160 m cast; far tiles receive only. The shadow pass is usually the largest
  draw-call multiplier.
- **Pre-upload streamed geometry:** a tile's buffers can be 15–20 MB; uploading in the frame it appears froze a case
  study for 100–150 ms. Keep a hidden helper mesh with draw range 0 and attach **one attribute per frame** of tiles about
  to switch (nearest and in-frustum first); `renderer` caches the GL buffer per attribute, so the real mesh then draws with
  no upload.
- **Builders use typed arrays** that grow by doubling (`Float32Array`, `Uint32Array`), not JS number arrays, and are set to
  `null` as each tile converts. *Why:* in a case study plain arrays took 2–3× the memory and pushed the tab past
  Chromium's heap limit (crash); laptops with 8 GB hit it first.
- **Floating origin:** when the camera is more than ~512 units from the origin, shift the world root back, snapped to a
  multiple of 64 so per-tile patterns (noise, textures in world space) don't jump (papertrails, MIT). float32 precision
  shows as vertex jitter past a few km.
- **`BatchedMesh`: measure first.** Evidence conflicts: in one case study `BatchedMesh` multi-draw stalled Chrome/ANGLE
  for ~100 ms per frame (many batches, many sub-draws) and was replaced by super-tiles; papertrails draws a whole endless
  tile world as **one `BatchedMesh` per material** (one draw plus one in the shadow pass, matrices written only while a
  tile moves) without trouble. Try it with the HUD's longest frame on the reference laptop, keep `?nobatch` (§10).
- **Mixed batched and plain shadow casters:** give the plain meshes their own `customDepthMaterial`
  (a `MeshDepthMaterial`), otherwise three.js swaps the shadow program twice per frame between the two kinds and
  generates garbage every frame (papertrails, MIT; verify on your three version).
- Distant city or hills: one `InstancedMesh` of bottomless boxes or blobs for everything past the tiles (one draw, no
  shadows, no collision); recipe in `cities-fields.md` §5.
- Showcase: larger near radius (×1.5–2), shadows to ~300 m; the structure stays.

## 13. Instance pools and dithered LOD cross-fades (`templates/pool.js`)

One `InstancedMesh` per prop kind and level, filled from a grid of buckets on **repack**, not every frame:
- Repack when the camera moved `clamp(maxDist × 0.02, 4, 40)` m or turned ~20°; walk only buckets within `maxDist`.
- Drop instances outside a **view wedge** (half the FOV plus a margin for turning between repacks), keep everything inside
  a small radius around the camera.
- Write **casters within `shadowDist` first, each part near → far.** Near-first helps early-z reject hidden foliage; the
  caster prefix lets the shadow pass draw only `shadowCount` instances (set `mesh.count` in `onBeforeShadow`, restore it in
  `onAfterShadow`).
- Upload only the written prefix (`addUpdateRange(0, count × 16)`); an empty pool is set `visible = false` and uploads
  nothing (a zero-length `bufferSubData` errors on some drivers).
- `pool.js` holds the bucketing, wedge, ordering and hysteresis logic, without Three.js, tested in `tests/pool.test.mjs`;
  the file header shows the Three.js glue.

**Complementary dithered cross-fade.** Near and far levels share a band around the switch distance
(`lodWeight`: 8 % of `D`, at least 10 m). Both read the same screen-space noise; the near level keeps a pixel when
`noise < w`, the far level when `noise >= w`, so together they cover every pixel exactly once: no hole, no double image.
Compute `w` per vertex from the live camera position, so fades stay smooth while repacks lag.

```glsl
// near level: w = weight of this level (from an instance attribute or computed in the vertex shader)
float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); // interleaved gradient noise (Jimenez 2014)
if (n >= vW) discard;          // far level: if (n < vW) discard;
```

- The dither reads as a stipple unless something smooths it: with TAA it resolves; **without TAA** (light profile usually)
  use MSAA alpha-to-coverage, or keep scale-to-0 fades (`perf.md` §3) for small objects and dither only for large ones seen briefly.
- Showcase: wider bands, more levels; light: two levels per kind, the far one often a code-drawn blob of the same colour.

*Why:* in a browser city game case study, one pool per prop kind and level kept draw calls proportional to the number
of kinds, not of objects, and the shadow pass to casters near the camera; LOD popping is the first thing critics flag
in frame runs (`scenewright-director` `verify.md` §1), and the complementary dither removes it.
- **One instanced mesh for many card kinds:** a per-instance atlas rectangle lets 40+ kinds of flat cards share one
  `InstancedMesh` (and the ground prints another). Give it a matching `customDepthMaterial` that reads the same rect,
  or alpha-tested shadows sample the whole atlas; upload only the changed instance range. *Why:* demo 09 round 4 went
  from 48–55 to 18–27 draw calls with more kinds on screen.
- **Hide empty instanced meshes** (`visible = count > 0`): an empty smoke, bat or firefly mesh still costs a draw call
  (spring scenes in demo 09 went from 40–41 to 37–38 calls).

## 14. Silent costs and pixel-size bugs (shader backgrounds, components, many canvases)

Bugs that don't throw and don't show in a single still, found reviewing a large catalogue of shader UI components.
- **`uResolution` in CSS pixels while `gl_FragCoord` is in buffer pixels.** At DPR 2 the UV runs 0..2: the pattern is
  half size, the centre of a radial fade moves to a corner. Pass the drawing-buffer size (`renderer.getDrawingBufferSize`,
  `gl.drawingBufferWidth`), and pass DPR separately for anything sized in CSS pixels (line widths, dot pitch).
- **Point sizes ignore DPR:** `gl_PointSize` is in buffer pixels; multiply by the pixel ratio or points shrink on
  high-DPI screens.
- **Time from frame count** (`t += 1/60`): twice as fast at 120 Hz. Integrate `dt` (`scenewright-director` `runtime.md` "Page
  lifecycle").
- **`transparent: true` on every material** (often to get a fade-in): every object is sorted each frame, depth writes
  are off, overdraw rises. Fade with `opacity` only while fading, then switch back to opaque; or dither.
- **Several WebGL contexts on one page** (one per card or button): the browser keeps about 16, drops the oldest without
  warning, and each context holds its own copies of shaders and textures. One renderer, scissored viewports.
- **Several Three.js versions in one product** (a vendored build next to the npm one): duplicate engine weight and
  behaviour that differs per scene (colour management changed around r152, lights to physical units around r155). Pin
  one version and note it in NOTES.
- **Deprecated colour API:** `renderer.outputEncoding` / `sRGBEncoding` were replaced by `outputColorSpace` /
  `SRGBColorSpace` and are gone in recent releases; code copied from older examples silently renders with wrong gamma
  or fails.
- **Per-cell Canvas 2D drawing** (tens of thousands of `fillRect`/`arc` calls with a new `rgb()` string each): CPU-bound
  on laptops. A grid of cells is a fragment shader; otherwise batch (`canvas-type.md`).
- **Effects that never sleep:** a hover toggle or a hero background that renders forever, also off screen; pause and
  render on demand (`scenewright-director` `runtime.md`).
- **A governor for full-screen shaders and component canvases** without GPU timers: average frame time over ~1–2 s; above
  ~23–26 ms lower the pixel ratio by a step (bigger step when far over), below ~14 ms raise slowly; keep a floor around
  0.55 of the capped DPR, and hysteresis so it does not oscillate. Disable MSAA when the scale drops well below 1.
