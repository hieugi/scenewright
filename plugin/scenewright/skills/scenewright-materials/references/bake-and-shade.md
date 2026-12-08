# Baking and shading: method A, method B, shader patches, decals, ground maps

Read this when: you implement a material: GPU or CPU bakes, shader patches, decals, ground maps.

Contents
1. Method A: one detail texture, triplanar, material branches (abyssal-garden)
2. Method B: material table, MRT bake, Sobel normal
3. Baking without freezing the page
4. Patching the engine's shader instead of rewriting it
5. Text, signs, decals with Canvas 2D
6. 2D ground map

Choosing A or B: `approach.md` §2. Code: `templates/pbr-bake.js` (GPU), `templates/matcore.js` (CPU, Web Worker).

---

## 1. Method A: abyssal-garden

From abyssal-garden (MIT, original author Noniv), paraphrased; verbatim code keeps the MIT notice.

**Bake one seamless 1024² `rgba8` texture once, with mipmaps:** `rg` = heightfield slope, `b` = height, `a` = mottling.
The heightfield is a light domain warp + 8-octave fbm + squared **ridges** `1 - |2·fbm - 1|` + **cracks**
`min(|2·fbm - 1|*7, 1)` (two layers multiplied) + Voronoi **pits** `(1 - ss(0, 0.34, F1)) * step(0.62, cellId)`; slopes
are central differences in the bake pass.

**At render time, sample triplanar at 4 scales** (×0.1, ×0.43, ×1.9, ×6.7); the finest only near the camera
(`ss(10, 1.5, dist)`); weights `pow(|n|, 4)`; the detail normal is the weighted sum times a per-material `bump`.

**Colour is a `matId` branch in the fragment shader**, e.g. layered rock:
```
st  = y*0.55 + A.h*1.6 + big*5 + big2*3   // bedding planes bent by noise
bed = hash(floor(st)); sf = fract(st)     // one colour per layer
alb = mix(grey, light brown, mottling) → tint by bed → darken at layer gaps (sf ≈ 0)
    → red/orange encrustation on bumps → green moss on upward faces (n.y)
alb *= 0.22 + 1.3*height                  // fake AO from the heightfield
```
More recipes: `noise-patterns.md` §6. **Anti-tiling:** sample the `a` channel at a tiny scale (`xz*0.013`) for large
colour patches. A baked tile whose repeat still shows: `recipes/hex-tiling.md`.

## 2. Method B: material table + MRT bake

From the harbor FPS case study (`scenewright-procedural` `references/case-studies.md`).

**The table is data:**
```
brick:   { fn:"brick",   size:.5, tile:1.8, bump:6 }
asphalt: { fn:"asphalt", size:1,  tile:2,   bump:1.6, hero:true }
```
`fn` names a GLSL `surf(uv)`; `tile` is metres per repeat; `bump` normal strength; `hero` allows 2048 instead of at most
1024, and resolution drops with the quality level. Results are cached by name; `stats()` reports `textureMB`, `genMs`,
`maxFrameMs`.

**Bake pass:** a full-screen quad into a **3-output (MRT)** target: `o0` albedo stored as `sqrt(color)` for dark-end
precision in 8 bits (decode by squaring); `o1` = (AO, roughness ≥ 0.03, metalness); `o2` height **split across two 8-bit
channels** (`floor(h*255)/255` and the fraction). Each `surf()` ends in `emit(col, alpha, h, ao, rough, metal)`; colours
are typed as sRGB via `L(r, g, b) = pow(rgb, 2.2)` and computed linear, from the real ranges (`physical-values.md`).

**Normal pass:** **3×3 Sobel** on the 16-bit height, `gx = (r - l)*0.5 + (ru + rd - lu - ld)*0.25` (likewise `gy`),
`n = normalize(-gx*k, -gy*k, 1)` with k = `bump` × texel scale; less noisy than a 2-point difference.

**Assigning in Three.js:** `map`, `aoMap`, `roughnessMap`, `metalnessMap`, `normalMap`. The colour map is
`SRGBColorSpace` if stored as sRGB, data maps linear (decode a `sqrt` albedo in the shader, or bake straight to sRGB).
`aoMap` needs `uv1` in r15x+; `pbr-bake.js` shares `uv`. One ORM texture feeds AO (R), roughness (G), metalness (B).

## 3. Baking without freezing the page

In the moss-brick/rusted-steel demo the GPU-baked version was "much better, you can feel the volume of the moss" but
"heavier and more stuttery to load" than CPU generation in a Web Worker. `templates/pbr-bake.js` does all of this:

- **Keep results on the GPU:** use `renderTarget.texture` as the map (`generateMipmaps: true`,
  `minFilter: LinearMipmapLinearFilter`). `readRenderTargetPixels` into a `DataTexture` is a synchronous readback that
  flushes the GPU and stalls the main thread on every pass. Read back only for CPU needs (export, collision), with
  `readRenderTargetPixelsAsync`.
- **Spread over frames:** one pass or material per frame, yielding with `requestAnimationFrame`; compile bake shaders
  ahead (`renderer.compile`) behind the loading screen.
- **Show early, refine later:** 256² first, 1024² swapped in after.
- **Large sizes in tiles:** 2048²-4096² in one draw is a second-long frame on an integrated GPU. Draw a 512² tile per
  frame with the target's scissor (the viewport still covers the texture so uv stays right). Mipmaps are rebuilt after
  **every** draw: enable `generateMipmaps` only on the first tile (to allocate all levels) and the last. Runs that had to
  write this themselves lost time.
- **CPU generation in a Web Worker:** module workers from a blob do not run over `file://`; use a classic worker or HTTP.
- **Measure the longest frame while loading**, not only total bake time; that is where users see the stutter. Show it in
  the HUD (`maxFrameMs`).

## 4. Patching the engine's shader (Three.js)

A new `ShaderMaterial` loses built-in lights, shadows and PBR. Instead use `material.onBeforeCompile`: add uniforms and
`replace` chunks such as `#include <map_fragment>`, `<roughnessmap_fragment>`, `<normal_fragment_maps>`. Typical
insertions: **wetness** (`weathering.md` §6), world-space **macro variation** against tiling, **triplanar** for terrain,
bad UVs or fragmented scan UVs, and the **close-up detail layer** (`closeup.md` §2).

- Set `material.customProgramCacheKey = () => 'variant-name'` for multiple variants.
- Chunk names change between Three.js versions: **pin the version** and verify every `replace` matched; report an error
  instead of silently skipping.
- Patched materials must still pass the clay render (`scenewright-lighting` `?clay=1`): patch the surface only, never geometry or
  lighting.

## 5. Text, signs, decals with Canvas 2D

- Draw with `fillRect`, `bezierCurveTo`, `fillText` (system fonts or a Google Font are the allowed "assets").
- **Ageing:** `globalCompositeOperation = "destination-out"` to punch seeded irregular flakes; thin scratch lines; dust
  specks; a dirt gradient from the bottom.
- Upload as `CanvasTexture` (Three.js) or with `copyExternalImageToTexture` (WebGPU). A decal is a thin quad casting no
  shadow. Bottle labels: `glass-liquid.md` §4.

## 6. 2D ground map

Abyssal bakes one 512² `rgba8` map over the whole world (`r` magenta grass, `b` a purple zone that shifts water and fog
tint, `a` sand); every shader reads it by `p.xz` to vary material and light per region without splitting meshes. It is
the cheapest smooth "biome" blend. From very high viewpoints a large-scale colour map matters more than detail textures
(procedural `gaps.md` §4).
