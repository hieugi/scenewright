# Code-generated content on Three.js

Read this when: you build with Three.js: when to use it, packaging, builder and merge, PBR bake, shader patches, instancing, skeletons, version pitfalls.

Use when the user picks Three.js, or the scene needs what Three.js does well out of the box: PBR + shadows + environment,
many object types, skinned characters, standard post-processing.

Source: the harbor FPS case study (Three.js r180) plus common practice. **Check API names against
your Three.js version**: they get renamed often.

Contents
1. When to use
2. Packaging
3. Shape builder
4. Materials
5. Lighting, environment, shadows
6. Instancing, particles, text
7. Skinned characters
8. Post-processing
9. Performance
10. Version and GPU pitfalls
11. Renderer choice (WebGL + GLSL or WebGPU + TSL) and official docs

## 1. When to use

| Pick Three.js | Three.js not needed |
|---|---|
| Many mesh object types, PBR, shadows, reflective environment | Full-screen raymarched scene (sky, clouds, SDF terrain): Three.js is just a full-screen quad, so write WebGL2/WebGPU directly (`raymarch.md`) |
| 3D game with collisions, several characters, skinned skeletons | 2D game: Canvas 2D (`characters.md` §1) |
| Fast to build, easy to maintain, user already knows Three.js | Very small file (under ~150 KB) or millions of custom instances (abyssal-garden) |

If the user hasn't chosen, offer the options with trade-offs instead of deciding alone (`scenewright-director` `references/runtime.md`).

## 2. Packaging

- **One file, offline:** bundle Three.js into the HTML with esbuild or Vite, tree-shaken, inlined in `<script>`.
  Harbor FPS: ~870 KB Three.js + 760 KB game code = 1.6 MB.
- **If network is allowed:** an import map to a CDN with a pinned version (`three@0.<r>.x`). Smaller file, no offline use.
- **Pin the version** and record it in NOTES, because APIs get renamed (`mergeBufferGeometries` → `mergeGeometries` in r151;
  multi-output render targets use `count` instead of `WebGLMultipleRenderTargets` around r163).
- **Keep readable module source** plus a build script, not only a minified bundle as the harbor FPS did.
- **Ready-made 3D models** in the scene: package them per `scenewright-models` (a separate model file means no `file://`).

## 3. Shape builder

A builder with a matrix stack (`push`/`pop`) and primitives `box` (small bevel to catch highlights), `cyl`, `tube`,
`bar(from, to)`, `beam`, lathe and loft from a 2D profile. Full description: `geometry.md` §3.

In Three.js:
- Each primitive makes a `BufferGeometry`, applies the current matrix (`applyMatrix4`), and goes into a **bucket per material**.
- Finish with `BufferGeometryUtils.mergeGeometries(bucket)`: **one `Mesh` per material** per object. Static level geometry
  merges into one group; mark moving objects so they stay separate.
- **Write dirt and AO into vertex color** (`setAttribute('color', …)`, `vertexColors: true`) from noise over position and
  height. No texture cost.
- Put an AABB collider and surface type (footstep and impact sounds) in `mesh.userData`.

## 4. Materials

Materials belong to `scenewright-materials`:
- GPU PBR bake that doesn't freeze the page: `templates/pbr-bake.js`, `bake-and-shade.md` §2–3;
- shader patches via `onBeforeCompile` (wetness, anti-tiling, triplanar, close-up detail): `bake-and-shade.md` §4;
- text, signs, decals in Canvas 2D: `bake-and-shade.md` §5.

The scene-building side only needs to:
- merge meshes per material (§3);
- compute UVs in real meters so materials tile at the right scale (`scaleUV`);
- write per-vertex dirt and AO into vertex color at build time (§3), so `scenewright-materials` can use it as a mask.

## 5. Lighting, environment, shadows

All lighting (units, exposure, code-built environments, shadows, bounce, AO, clay checks) lives in `scenewright-lighting`;
Three.js helpers in its `templates/lighting-rig.js`.

What stays here because it is geometry:
- **Displacement budget:** grid density follows size *on screen*, not texture resolution. A normal map plus a moderate mesh
  usually suffices; dense displacement only for close or grazing views. Heavily displaced objects cast shadows through a
  low-poly proxy (`scenewright-lighting` `shadows-soft.md` §8).
- Fog: `scene.fog`, or a shader patch for height fog (`lighting-post.md` §1).

## 6. Instancing, particles, text

- Repeated objects (rocks, trees, grass, raindrops): `InstancedMesh`, update `instanceMatrix` once or per group, never per
  frame. Swaying leaves and grass: `onBeforeCompile` on the vertex shader driven by `t` (`geometry.md` §5).
- Particles: one `Points` or quad `InstancedMesh`, position a function of `t` in the shader (`animation-video.md` §2).

## 7. Skinned characters

Use `scenewright-animation`: skeleton with standard names built from joint numbers, tubes along bones with parametric skin
weights, clips in character space shared with model rigs, runtime (`templates/rig.js`), springs and cloth. Quick
rigid-part creatures (each part a `Mesh` under an `Object3D` joint): `characters.md` §3.

## 8. Post-processing

`EffectComposer` → `RenderPass` → `UnrealBloomPass` → `OutputPass`. Tone mapping, exposure, bloom, grading, dither:
`scenewright-lighting` `tonemapping-post.md` §8–9.

## 9. Performance

- **Draw calls are the main cost** in mesh scenes: merge per material, instance, keep few distinct materials.
- `renderer.setPixelRatio(min(devicePixelRatio, 1.5))` on laptops; pick the quality level at load and lock it
  (`raymarch.md` §4 applies here too).
- Measure with `renderer.info` plus an fps HUD on the real target machine; `.dispose()` what you no longer use.
- Hitches on first use, per-pass GPU time, big worlds, instance pools: `perf-scale.md` §9–13.

## 10. Version and GPU pitfalls

Each was hit in a Three.js r186 project (a browser city game case study); **verify on your three version** before
working around it, and keep the workaround behind a flag so it can be dropped on upgrade.
- **Cards with an offset back copy (thickness) must be mirrored through the atlas rect (UV), never by negative scale**,
  or the core shows on the wrong side.
- **Negative scale per instance flips the winding** (Three.js fixes it per object, not per instance), so mirrored
  `DoubleSide` cards in an `InstancedMesh` are lit as back faces and turn dark. Flip the normal by the sign of the
  instance matrix determinant in the shader, or mirror the UVs instead of the scale (demo 09).
- **16 fragment texture units.** Macs and ANGLE on D3D11 often expose 16 samplers per fragment shader. A material that
  adds samplers (shadow cascades + env + several maps + a light-data texture) **fails to link and the mesh silently
  disappears**. After warm-up (`perf-scale.md` §9), list programs whose link failed (`renderer.debug.onShaderError`, or check
  `renderer.info.programs` diagnostics), and rebuild those materials with a define that drops optional samplers (a uniform
  array instead of a data texture, fewer cascades). Test on the lowest device before calling a scene done.
- **Redundant uniform uploads.** Matrix-array uniforms (cascade matrices, bone arrays) can be re-uploaded on every
  material switch even when unchanged; one case measured ~100 uploads costing ~13 ms per frame. If per-pass timing shows
  CPU-bound frames with many materials, cache the last array value per program and location and skip identical uploads.
- **Layer filters in the shadow pass.** In r186 the shadow pass tested object layers against the main camera, not the
  shadow camera, so "this layer casts only into far cascades" was ignored. Workaround: swap the camera's layer mask while
  each shadow light renders.
- **`polygonOffset` with `reversedDepthBuffer`.** Only the factor was negated, so decals and coplanar overlays
  flickered; re-issue the offset with both factor and units negated (or lift decals a few mm instead).
- **Mixed batched and plain shadow casters** rebuild the depth program twice per frame: `perf-scale.md` §12.

## 11. Renderer choice (WebGL + GLSL or WebGPU + TSL) and official docs

- **Two renderers, two shader systems.** `WebGLRenderer` (from `three`) runs GLSL: `ShaderMaterial`,
  `RawShaderMaterial` and `onBeforeCompile` patches. `WebGPURenderer` (from `three/webgpu`, `await renderer.init()`)
  runs **node materials written in TSL** (`three/tsl`: `MeshStandardNodeMaterial`, `colorNode`, `positionNode`...)
  and falls back to a WebGL2 backend where WebGPU is missing. Why it matters: **GLSL materials and `onBeforeCompile`
  patches do not run under `WebGPURenderer`**, so switching the renderer is a rewrite of every custom material, not a
  flag. Post-processing differs too (`EffectComposer` passes are WebGL-only; WebGPU uses node post-processing).
- **Default for this skill: `WebGLRenderer` + GLSL.** Templates, recipes, `glsl-lint` / `glsl-check` and the shader
  patches in §4 are GLSL, and WebGL2 runs on every target browser today. **Pick `WebGPURenderer` + TSL** when the scene
  needs compute (GPU particles or simulation that WebGL can only fake with ping-pong textures), or the user's project
  already uses it. Mixing is not possible inside one renderer: decide before writing materials, record it in the brief.
- Hand-written WebGPU without Three.js (WGSL, one full-screen pass) stays the choice for raymarched scenes (§1).
- **Official docs written for models:** Three.js `https://threejs.org/docs/llms.txt`, React Three Fiber
  `https://r3f.docs.pmnd.rs/llms.txt`, drei `https://drei.docs.pmnd.rs/llms.txt`. Read the one for the library in use
  when an API name is in doubt. They tell you to use the newest release; **keep the pinned version** (§2) and check
  names against it, because a demo that silently moves to a new release changes look and APIs.
