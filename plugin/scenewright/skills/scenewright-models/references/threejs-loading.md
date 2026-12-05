# Loading models in Three.js

Read this when: you load a model in Three.js: Draco, KTX2, meshopt, colour space, materials, skins, animation, disposal.

API names checked against Three.js **r180** (`three@0.180.0`); re-check on other versions, Three.js changes APIs often.
Pin the version in the import map or bundle and note it in NOTES (`scenewright-procedural` `threejs.md` §2).

Contents
1. Loaders and decoders
2. Load, place, dispose with model-fit.js
3. Color and materials
4. Rigged models and animation
5. Many copies
6. Loading experience and errors
7. Where it runs

---

## 1. Loaders and decoders

```js
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';   // ~28 KB, wasm embedded

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);       // before loading meshopt-compressed files
```

Only when the file uses Draco or KTX2 (`glb-inspect` lists required extensions):

```js
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
const draco = new DRACOLoader().setDecoderPath('libs/draco/');      // copy three/examples/jsm/libs/draco/ next to the page
const ktx2 = new KTX2Loader().setTranscoderPath('libs/basis/').detectSupport(renderer); // copy libs/basis/
loader.setDRACOLoader(draco); loader.setKTX2Loader(ktx2);
```

Both fetch separate wasm/JS by path: forget to copy them and you get "failed to fetch", and single-file builds get hard.
Convert to meshopt where possible (`budget-optimize.md` §5). GLTFLoader handles natively `EXT_meshopt_compression`,
`KHR_mesh_quantization`, `EXT_texture_webp`, `EXT_mesh_gpu_instancing`, `KHR_texture_transform`, the `KHR_materials_*`
family and `KHR_materials_variants`.

## 2. Load, place, dispose with model-fit.js

```js
import { loadModel, fitModel, collectColliders, playAnimations, disposeModel } from './model-fit.js';

const gltf = await loadModel(THREE, 'models/pizza.glb', { GLTFLoader, MeshoptDecoder });
const pizza = fitModel(THREE, gltf.scene, {
  size: { maxXZ: 0.32 },          // one real dimension (m) — takes precedence over the file's units
  on: [0, boardTopY, 0],          // bottom sits on the board
  rotateY: 0.4,
  envMapIntensity: 1.0,           // same value as the code-drawn objects
});
scene.add(pizza);
cameraColliders.push(...collectColliders(THREE, pizza, { pad: 0.01 }));
const mixer = playAnimations(THREE, gltf.scene, gltf.animations);   // null without animations
// every frame: mixer?.update(dt);  removing: disposeModel(pizza)
```

`fitModel` wraps the model in two `Group`s (the file's transforms stay untouched, since animations may drive them),
applies `unit`/`zUp`, scales to `size`, places by bbox and enables shadows.

## 3. Color and materials

- GLTFLoader marks color and emissive maps `SRGBColorSpace`, other maps linear; do the same when swapping textures.
- Tone mapping, exposure and `outputColorSpace` belong to the renderer and are shared with the code parts — never
  brighten one model through exposure.
- glTF materials become `MeshStandardMaterial`, or `MeshPhysicalMaterial` with `KHR_materials_*`.
  `transmission` renders the scene an extra time — expensive on integrated GPUs; for small or distant glass use
  `transparent + opacity` + env map. `sheen` and `clearcoat` are cheap, keep them.
- Add detail without rewriting the material via `onBeforeCompile` (`scenewright-procedural` `threejs.md` §4): gloss variation,
  wetness, an oil layer in world coordinates, keeping the engine's lighting, shadows and IBL.
- `vertexColors` models (converted PLY scans) need `vertexColors: true` (set automatically when `COLOR_0` exists).

## 4. Rigged models and animation

- `AnimationMixer(root)` → `mixer.clipAction(clip).play()`; switch with
  `actionB.reset().play(); actionA.crossFadeTo(actionB, 0.3, false)`. `mixer.update(dt)` each frame with `dt` clamped to
  about 0.1 s so a returning tab doesn't jump.
- **`SkinnedMesh` frustum culling** uses the bind-pose bbox, so animated models vanish at the screen edge: set
  `frustumCulled = false` for small models, or `computeBoundingSphere()` after playing a while.
- Root motion: keep it in the clip, or delete the root bone's position track and move the `Group` in code — not both.
- Code motion on existing bones (look-at, spring tails, feet on terrain): rotate `bone.quaternion` after `mixer.update`
  (`scenewright-procedural` `characters.md` §4).

## 5. Many copies

- **Static** (cherry tomatoes, leaves, rocks): one `InstancedMesh` from the model's geometry + material, per-instance
  matrices from a seed (`scenewright-procedural` `geometry.md`). One draw call.
- **Rigged:** `clone` from `three/addons/utils/SkeletonUtils.js` per copy (`Object3D.clone()` shares one skeleton); one
  `AnimationMixer` per copy, phase offset by seed.
- Variants: vary color/gloss with `onBeforeCompile` + instance attributes instead of duplicating materials.

## 6. Loading experience and errors

- Code parts first; load models in parallel with `onProgress` driving a bar (`event.total` may be 0 without
  `Content-Length` — show a status instead).
- `await renderer.compileAsync(scene, camera)` after adding the model, before hiding the loading screen; it covers only
  the current state, so also warm shadow, mirror and mode-only variants (`scenewright-procedural` `perf-scale.md` §9).
- **A load error must not blank the page:** `try/catch` around `loadModel`, a code-drawn stand-in of the same size and one
  line of notice — the same rule as wrapping each subsystem so the frame loop survives (`scenewright-procedural` `perf.md` §1).
- `disposeModel` (geometry, materials, textures) when switching variants or leaving the scene.

## 7. Where it runs

- **`file://` fails:** browsers block local `fetch` (CORS error). Serve over HTTP (`python3 -m http.server`, `npx serve`)
  or embed the model (`packaging.md`).
- WebGPU needs https or localhost; plain `http://` on a LAN means `WebGLRenderer`.
- Software rendering (a machine without a GPU, e.g. SwiftShader) is fine for verification shots, not for fps.
