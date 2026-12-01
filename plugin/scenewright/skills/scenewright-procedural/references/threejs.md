# Code-generated content on Three.js

Use when the user picks Three.js, or the scene needs what Three.js does well out of the box: PBR + shadows + environment,
many object types, skinned characters, standard post-processing.

Source: the harbor FPS case study (Three.js r180) plus common practice. **Check API names against
your Three.js version**: they get renamed often.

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
  low-poly proxy (`scenewright-lighting` `shadows.md` §8).
- Fog: `scene.fog`, or a shader patch for height fog (`lighting-post.md` §1).

## 6. Instancing, particles, text

- Repeated objects (rocks, trees, grass, raindrops): `InstancedMesh`, update `instanceMatrix` once or per group, never per
  frame. Swaying leaves and grass: `onBeforeCompile` on the vertex shader driven by `t` (`geometry.md` §5).
- Particles: one `Points` or quad `InstancedMesh`, position a function of `t` in the shader (`animation-video.md` §2).

## 7. Skinned characters

Two levels, details in `characters.md` §3:
- **Rigid parts:** each part is a `Mesh` under an `Object3D` joint; rotate joints by `t`. No skinning; suits low-poly or robots.
- **Soft skeleton:** a `Bone` hierarchy + `Skeleton`. Merge geometry from the parts, compute `skinIndex`/`skinWeight`
  (4 nearest bones by distance to the bone segment, smooth weights), create a `SkinnedMesh` and `bind(skeleton)`. Animate
  by rotating bones by `t`, or build an `AnimationClip` from `QuaternionKeyframeTrack`s and play it through an
  `AnimationMixer` to blend actions (walk to run).

## 8. Post-processing

`EffectComposer` → `RenderPass` → `UnrealBloomPass` → `OutputPass`. Tone mapping, exposure, bloom, grading, dither:
`scenewright-lighting` `units-exposure.md` §8–9.

## 9. Performance

- **Draw calls are the main cost** in mesh scenes: merge per material, instance, keep few distinct materials.
- `renderer.setPixelRatio(min(devicePixelRatio, 1.5))` on laptops; pick the quality level at load and lock it
  (`raymarch.md` §4 applies here too).
- Measure with `renderer.info` plus an fps HUD on the real target machine; `.dispose()` what you no longer use.
