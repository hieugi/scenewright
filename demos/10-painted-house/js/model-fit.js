// Copy of scenewright-models templates/model-fit.js (v0.35.0), kept beside the demo so the page runs on its own.
// model-fit.js — put a loaded glTF model into the scene correctly: real size, standing on a surface, shadows,
// shared lighting environment, camera colliders, memory release.
// Written for the scenewright-models skill, free to use. ES module with no hard import of 'three':
// functions that need Three.js take THREE as a parameter, so the file works with a bundle or an import map,
// and the pure math is testable in Node.
//
//   import * as THREE from 'three';
//   import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
//   import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
//   const gltf = await loadModel(THREE, 'models/pizza.glb', { GLTFLoader, MeshoptDecoder });
//   const pizza = fitModel(THREE, gltf.scene, { size: { maxXZ: 0.33 }, on: [0, tableTopY, 0] });
//   scene.add(pizza); colliders.push(...collectColliders(THREE, pizza));

// ============================================================ pure math (testable)

// bbox size [x,y,z] + target (meters) → uniform scale factor.
// target: { height } | { width } | { depth } | { maxDim } | { maxXZ } | number (= maxDim)
// Pick ONE dimension measurable in real life (pizza diameter, bottle height); don't force all three.
export function fitScale(size, target) {
  const t = typeof target === 'number' ? { maxDim: target } : target || {};
  const [x, y, z] = size;
  const pairs = [
    ['height', y], ['width', x], ['depth', z],
    ['maxDim', Math.max(x, y, z)], ['maxXZ', Math.max(x, z)],
  ];
  for (const [k, cur] of pairs) {
    if (t[k] != null) {
      if (!(cur > 0)) throw new Error(`fitScale: model dimension "${k}" is zero`);
      return t[k] / cur;
    }
  }
  return 1;
}

// bbox (scaled) + placement point → offset so the XZ center sits on the point and the bottom (minY) touches the surface.
// anchor 'bottom' (default: on a table/floor) | 'center' (floating, orbit around the center).
export function placeOffset(min, max, on = [0, 0, 0], anchor = 'bottom') {
  const cx = (min[0] + max[0]) / 2, cz = (min[2] + max[2]) / 2;
  const y = anchor === 'center' ? (min[1] + max[1]) / 2 : min[1];
  return [on[0] - cx, on[1] - y, on[2] - cz];
}

// File unit → meters
export const UNIT_SCALE = { m: 1, dm: 0.1, cm: 0.01, mm: 0.001, inch: 0.0254, ft: 0.3048 };

// Z-up exports (Blender without +Y up, many scan/CAD apps) → rotate −90° about X to get Y-up
export const Z_UP_TO_Y_UP = [-Math.PI / 2, 0, 0];

// Estimate how many pixels the model covers on screen: to pick an LOD level or decide whether a 2K texture is needed.
// radius (m), distance (m), fovY (degrees), viewportH (px) → on-screen diameter (px)
export function screenDiameterPx(radius, distance, fovY, viewportH) {
  if (distance <= radius) return viewportH;
  const ang = 2 * Math.asin(Math.min(1, radius / distance));
  return (ang / ((fovY * Math.PI) / 180)) * viewportH;
}

// Texture edge that suffices when the object covers `px` pixels on screen (closest approach), rounded up to a power of 2, capped.
// A texture larger than the pixels it is drawn into is wasted memory.
export function textureSizeFor(px, cap = 2048) {
  let s = 256;
  while (s < px && s < cap) s *= 2;
  return s;
}

// ============================================================ needs Three.js

// Load glTF/GLB. meshopt is on by default (embedded decoder, works in a single file).
// Draco/KTX2 are attached only when their loaders are passed in (they need separate wasm files — see references/threejs-loading.md).
export async function loadModel(THREE, url, { GLTFLoader, MeshoptDecoder, dracoLoader, ktx2Loader, renderer, onProgress } = {}) {
  const loader = new GLTFLoader();
  if (MeshoptDecoder) loader.setMeshoptDecoder(MeshoptDecoder);
  if (dracoLoader) loader.setDRACOLoader(dracoLoader);
  if (ktx2Loader) { if (renderer) ktx2Loader.detectSupport(renderer); loader.setKTX2Loader(ktx2Loader); }
  return loader.loadAsync(url, onProgress);
}

// Set the model's size, position and orientation; enable shadows; unify the lighting environment.
// opts:
//   unit      'cm' | 'mm' | ... — file unit (when glb-inspect reports wrong units)
//   zUp       true if the model lies on its back (Z-up export)
//   size      target for fitScale (takes precedence over unit)
//   on        [x,y,z] placement point; anchor 'bottom' | 'center'
//   rotateY   rotation about the vertical axis (rad) after placement
//   cast/receive  shadows (default true/true)
//   envMapIntensity  same value as the code-drawn objects so both read equally bright
export function fitModel(THREE, root, opts = {}) {
  const { unit, zUp, size, on = [0, 0, 0], anchor = 'bottom', rotateY = 0, cast = true, receive = true, envMapIntensity } = opts;
  // wrap in a group so the file's own transforms (which animations may drive) stay untouched
  const inner = new THREE.Group();
  inner.add(root);
  if (zUp) inner.rotation.set(...Z_UP_TO_Y_UP);
  if (unit) inner.scale.setScalar(UNIT_SCALE[unit] ?? 1);
  const holder = new THREE.Group();
  holder.add(inner);
  holder.updateMatrixWorld(true);

  let box = new THREE.Box3().setFromObject(holder);
  if (size != null) {
    const s = box.getSize(new THREE.Vector3());
    inner.scale.multiplyScalar(fitScale([s.x, s.y, s.z], size));
    holder.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(holder);
  }
  const off = placeOffset(box.min.toArray(), box.max.toArray(), on, anchor);
  inner.position.add(new THREE.Vector3(...off));
  // rotate about the vertical axis through the placement point
  holder.position.set(on[0], 0, on[2]);
  inner.position.x -= on[0]; inner.position.z -= on[2];
  holder.rotation.y = rotateY;

  holder.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = cast; o.receiveShadow = receive;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (envMapIntensity != null && 'envMapIntensity' in m) m.envMapIntensity = envMapIntensity;
      // color textures must be sRGB, data maps linear (GLTFLoader sets this; keep it when swapping maps yourself)
      if (m.map) m.map.anisotropy = Math.max(m.map.anisotropy || 1, 4);
    }
  });
  holder.updateMatrixWorld(true);
  return holder;
}

// Per-mesh world AABB colliders — feed them to the camera collision system (scenewright-procedural references/camera.md).
// minSize: skip tiny pieces (topping crumbs) to keep the list short.
export function collectColliders(THREE, root, { minSize = 0.01, pad = 0 } = {}) {
  root.updateMatrixWorld(true);
  const out = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const b = new THREE.Box3().setFromObject(o);
    const s = b.getSize(new THREE.Vector3());
    if (Math.max(s.x, s.y, s.z) < minSize) return;
    if (pad) b.expandByScalar(pad);
    out.push(b);
  });
  return out;
}

// Play the animations in the file (if any). Returns the mixer; call mixer.update(dt) every frame.
export function playAnimations(THREE, root, clips, { name, all = false } = {}) {
  if (!clips?.length) return null;
  const mixer = new THREE.AnimationMixer(root);
  const pick = all ? clips : [clips.find((c) => c.name === name) || clips[0]];
  for (const c of pick) mixer.clipAction(c).play();
  return mixer;
}

// Free the model's geometry, materials and textures when removing it (model or variant swap).
export function disposeModel(root) {
  const seen = new Set();
  root.traverse((o) => {
    if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) {
      if (seen.has(m)) continue;
      seen.add(m);
      for (const v of Object.values(m)) if (v && v.isTexture && !seen.has(v)) { seen.add(v); v.dispose(); }
      m.dispose();
    }
  });
  root.removeFromParent?.();
}
