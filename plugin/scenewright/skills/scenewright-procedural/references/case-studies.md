# The two source projects

Read this when: you want the numbers and structure of the two source projects, and what to take from them or avoid.

Both were written by AI and reach high quality with almost no asset files. The harbor FPS details below were checked
in its beautified bundle.

## abyssal-garden

- **Origin:** original by Noniv, MIT license. Code taken from it keeps the copyright notice.
- **Genre:** free-swim underwater scene, no game goal; 6 viewpoints and a 60-second flight path.
- **Stack:** hand-written WebGPU, no engine; one 96 KB `index.html`; Node + esbuild. Source in `source/src/`: `math.js`
  (RNG, noise, Surface Nets, icosphere), `shaders.js` (all WGSL), `world.js` (layout, scattering), `main.js` (renderer,
  camera, collision, dynamic resolution), `quality.js`, `audio.js`, `dev.js` (benchmark).
- **Scale:** 512×80×512 voxel terrain; ~2 million leaves; tens of thousands of rocks; thousands of corals and fish.
- **How it was made:** one prompt with a clear priority order (visual quality → stable frames → small size); constraints: no
  engine, no assets, no per-frame allocation. Two gates: an image-only critic (6 poses at 2560×1440 + a flight recording),
  iterated until no issue above "minor"; GPU timestamps + frame-time log (mean, p99, max).

**Take:** SDF density field with hand-placed primitives; scattering around the camera path; all motion as `f(t)` in the
vertex shader; leaves built in the shader; analytic fog, sky-light volume, half-res god rays, post chain; dynamic
resolution and self-recovering quality levels; the critic process.

**Limits:** ambience only, no SFX; materials mostly rock and creatures, no varied man-made objects; no video export; audio
not frame-locked; no physics or game logic.

## Harbor FPS

- **Origin:** a single AI-written HTML file, later unpacked into a repo; its techniques are reused freely.
- **Genre:** 3D FPS in a rainy harbor; enemies, weapons, indoor and outdoor.
- **Stack:** bundled Three.js r180 (~870 KB) + ~760 KB game code in one 1.6 MB `index.html`. **Minified bundle only**, no source.
- **Not generated in code:** Google Fonts, the engine, level coordinates (hand-placed data).

| Area | Approach |
|---|---|
| Seed | FNV-1a hash of a name → mulberry32; variants = different seeds |
| Materials | Table `{fn, size, tile, bump, hero}`. Each material is a GLSL `surf(uv)` → MRT (sqrt-encoded albedo, ORM, 16-bit height across 2 channels) → 3×3 Sobel normal → mipmaps. Cached by name. Seamless noise with a PCG hash. Shared damage model (chip, stain, run). |
| Engine shaders | `onBeforeCompile` injects wetness, macro variation, triplanar into `MeshStandardMaterial` |
| Text, signs | Canvas 2D → aged with `destination-out` → `CanvasTexture` |
| Mesh | Matrix-stack builder (beveled `box`, `cyl`, `tube`, `bar`, `beam`, `decal`, lathe), per-material buckets → merge; dirt and AO in vertex color; prop catalog with AABB colliders; static level merged into "level-merged" |
| Sea | Gerstner-style waves: **JS generates the GLSL** from an array of wave parameters |
| Shadow | `shadowMap.autoUpdate = false`, computed once, as in abyssal-garden |
| Audio | Offline DSP (noise, RBJ biquad, swept biquad, envelope, modal, chirp, crackle, tanh, loop crossfade). Recipe table of ~60 sounds `{gen, n, sr, peak, bus, max, pri, boot}`. Generators as `function*`, 6 ms/12 ms scheduler with priority bumping. Bus → indoor lowpass → compressor → oversampled soft clip. Generated IRs (outdoor, warehouse). HRTF panner. 5-layer music via `setIntensity`. |

**Take:** data-driven material table + MRT bake; damage model with zone masks; hard-surface bucket builder; DSP + recipes +
chunked synthesis; state-driven buses and reverb; layered music; a `stats()` function that measures generation cost.

**Avoid:** shipping without source (a 50,000-line bundle can't be maintained); 1.6 MB when the goal is light.

## Where they converge

Two independent projects arrived at the same points, so this is the most trustworthy core:
1. Seeded mulberry32 RNG, one stream per system or name.
2. Hand-placed layout as data, detail from noise.
3. Bake at load: textures, static shadows, audio or IRs.
4. Meshes from a hand-written builder, merged or instanced to cut draw calls.
5. Fully synthesized audio, reverb from generated IRs, limiter/compressor on master.
6. Everything in one HTML file, depending only on fonts or the engine.
