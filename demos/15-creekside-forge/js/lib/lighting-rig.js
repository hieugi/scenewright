// lighting-rig.js — Three.js helpers for scenewright-lighting. Written for scenewright, free to use.
// Every function takes THREE as its first argument (no import), so it works with an import map, a bundle or inline code.
// Written and tested with Three.js r170 (physical lights, ShaderMaterial with <tonemapping_fragment>/<colorspace_fragment>).
// When changing versions, recheck the places marked "(r1xx)".
//
// Single HTML file: paste light-units.js and this file into one <script type="module"> and drop the import line.
import { contactGap, fitDirectionalShadow, halton, pcssEncode, regionStats, stops } from './light-units.js';

// ---------------------------------------------------------------------------------------------------------------
// 1. Every solid object casts and receives shadows
// ---------------------------------------------------------------------------------------------------------------

/**
 * Enables castShadow/receiveShadow on every Mesh under `root`, except:
 * - objects flagged userData.noShadow (lamp housings, softbox panels placed at the light source — casting would block that light);
 * - very small objects (diameter < minSize meters), only with skipTiny.
 * On by default and switched off deliberately, rather than opted in: opting in is how the important object (the tabletop) gets missed.
 * Returns { cast, skipped } for NOTES / __check().
 */
export function castAllShadows(root, { skipTiny = false, minSize = 0.01 } = {}) {
  let cast = 0;
  const skipped = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (o.userData.noShadow) { o.castShadow = false; o.receiveShadow = o.userData.receiveShadow ?? true; skipped.push(o.name || o.uuid); return; }
    if (skipTiny) {
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      const s = o.matrixWorld.getMaxScaleOnAxis?.() ?? 1;
      if (o.geometry.boundingSphere.radius * 2 * s < minSize) { o.castShadow = false; o.receiveShadow = true; skipped.push(o.name || o.uuid); return; }
    }
    o.castShadow = true;
    o.receiveShadow = true;
    cast++;
  });
  return { cast, skipped };
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Clay render (?clay=1)
// ---------------------------------------------------------------------------------------------------------------

/**
 * Replaces materials with neutral gray clay to check light and shadow in isolation.
 * Keeps what belongs to SHAPE and LIGHT: normalMap, displacement, aoMap, lightMap, alpha cutout (leaves, fences),
 * emissive, side. Drops what belongs to the SURFACE: color, map, roughness/metalness maps, transmission.
 * Leaves untouched: MeshBasicMaterial (sky, light panels, HUD), Points, Line, Sprite, objects with userData.keepInClay.
 * Transparent objects (transparent/transmission) become translucent clay (opacity 0.35) so what is behind stays visible.
 * Custom ShaderMaterials are replaced too (vertex-shader motion is lost): to keep one, set userData.keepInClay
 * and add a uClay uniform to that shader yourself.
 * albedo is a LINEAR value (0.45 ≈ sRGB 0.70 ≈ #b3b3b3), roughness 0.7: broad highlights visible, no mirror shine.
 * Returns a restore() function.
 */
export function applyClay(THREE, root, { albedo = 0.45, roughness = 0.7, transparentOpacity = 0.35 } = {}) {
  const saved = [];
  const cache = new Map();
  const make = (m) => {
    if (!m || m.isMeshBasicMaterial || m.userData?.keepInClay) return m;
    if (cache.has(m)) return cache.get(m);
    const c = new THREE.MeshStandardMaterial({ color: new THREE.Color(albedo, albedo, albedo), roughness, metalness: 0 });
    c.name = 'clay';
    c.side = m.side ?? THREE.FrontSide;
    c.shadowSide = m.shadowSide ?? null;
    c.flatShading = !!m.flatShading;
    for (const k of ['normalMap', 'normalMapType', 'normalScale', 'bumpMap', 'bumpScale', 'displacementMap', 'displacementScale',
      'displacementBias', 'aoMap', 'aoMapIntensity', 'lightMap', 'lightMapIntensity', 'alphaMap', 'alphaTest']) {
      if (m[k] !== undefined && m[k] !== null) c[k] = m[k]?.clone && !m[k].isTexture ? m[k].clone() : m[k];
    }
    if (m.emissive && (m.emissiveIntensity ?? 1) > 0 && (m.emissive.r + m.emissive.g + m.emissive.b > 0 || m.emissiveMap)) {
      c.emissive = m.emissive.clone();
      c.emissiveMap = m.emissiveMap ?? null;
      c.emissiveIntensity = m.emissiveIntensity ?? 1;
    }
    // Alpha cutout from the original material's map (leaves painted on a texture): use the map's alpha, drop color.
    if (m.map && m.alphaTest > 0) {
      c.map = m.map;
      c.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>',
          '#ifdef USE_MAP\n  diffuseColor.a *= texture2D( map, vMapUv ).a;\n#endif'); // vMapUv: r151+
      };
      c.customProgramCacheKey = () => 'clay-alpha-cut';
    }
    if (m.transparent || (m.transmission ?? 0) > 0) {
      c.transparent = true;
      c.opacity = transparentOpacity;
      c.depthWrite = false;
    }
    cache.set(m, c);
    return c;
  };
  root.traverse((o) => {
    if (!o.isMesh || o.isSprite) return;
    const orig = o.material;
    const clay = Array.isArray(orig) ? orig.map(make) : make(orig);
    if (clay !== orig) { saved.push([o, orig]); o.material = clay; }
  });
  return function restore() {
    for (const [o, m] of saved) o.material = m;
    for (const c of cache.values()) if (c.name === 'clay') c.dispose();
  };
}

// ---------------------------------------------------------------------------------------------------------------
// 3. Shadow frustum fitted tightly to the main area
// ---------------------------------------------------------------------------------------------------------------

/**
 * DirectionalLight: fits the orthographic shadow camera tightly around `target` (Object3D or Box3), keeping the light's
 * current direction (light.position − light.target.position). SpotLight: only tightens the frustum around the object.
 * Returns { extent, texel } (m) for NOTES: texel should be under ~1/50 of the smallest object that needs a sharp shadow.
 */
export function fitShadow(THREE, light, target, { margin = 0.02, farExtra, nearExtra } = {}) {
  const box = target.isBox3 ? target : new THREE.Box3().setFromObject(target);
  const size = light.shadow.mapSize.x;
  if (light.isDirectionalLight) {
    const dir = new THREE.Vector3().subVectors(light.position, light.target.position).normalize();
    const f = fitDirectionalShadow(dir.toArray(), { min: box.min.toArray(), max: box.max.toArray() }, { margin, farExtra, nearExtra });
    light.position.fromArray(f.position);
    light.target.position.fromArray(f.target);
    light.target.updateMatrixWorld();
    if (!light.target.parent && light.parent) light.parent.add(light.target);
    Object.assign(light.shadow.camera, { left: f.left, right: f.right, top: f.top, bottom: f.bottom, near: f.near, far: f.far });
    light.shadow.camera.updateProjectionMatrix();
    if (light.userData.pcssAngle) setPCSS(light, light.userData.pcssAngle);
    return { extent: f.extent, texel: f.extent / size };
  }
  if (light.isSpotLight) {
    // A spot's shadow frustum covers the WHOLE cone by default (45° at 1.8 m = 3.6 m over 2048 texels): shadows at the
    // base of small objects leak and blur. Narrow it with shadow.focus (shadow fov = 2·angle·focus) to fit the object,
    // and near/far around it. The light must aim at the object's center (light.target): the frustum is symmetric about its axis.
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const d = light.position.distanceTo(sphere.center);
    const r = sphere.radius + margin;
    const axis = new THREE.Vector3().subVectors(light.target.position, light.position).normalize();
    const toC = new THREE.Vector3().subVectors(sphere.center, light.position).normalize();
    const off = Math.acos(Math.min(1, Math.max(-1, axis.dot(toC)))); // object center offset from the light axis
    const need = Math.min(light.angle, Math.asin(Math.min(1, r / d)) + off);
    light.shadow.focus = Math.min(1, need / light.angle);
    light.shadow.camera.near = Math.max(0.02, d - r);
    light.shadow.camera.far = d + r;
    light.shadow.camera.updateProjectionMatrix();
    const extent = 2 * d * Math.tan(need);
    return { extent, texel: extent / size };
  }
  throw new Error('fitShadow: only DirectionalLight and SpotLight are supported');
}

// ---------------------------------------------------------------------------------------------------------------
// 4. Reflection environment matching the visible lights
// ---------------------------------------------------------------------------------------------------------------

/**
 * Builds scene.environment from emissive panels at the exact position and size of the softboxes / windows, inside a
 * dark "room". Glossy objects then reflect exactly the lights present in the scene.
 * panels: [{ position:[x,y,z], lookAt:[x,y,z], size:[w,h], radiance, color:[r,g,b] linear (default white) }]
 *   radiance on the same scale as the lights (pre-exposed): luminanceFromCandela(spot cd, w*h) for a softbox.
 * room: { size:[x,y,z], radiance } — walls, floor, ceiling seen from the center (very faint bounce). Omit = black.
 * center: where the "env camera" sits — the product's center. PMREM captures from the origin, so everything is offset by center.
 */
export function envFromPanels(THREE, renderer, { panels = [], room = null, center = [0, 0, 0], sigma = 0.02 } = {}) {
  const scene = new THREE.Scene();
  const disposables = [];
  const off = new THREE.Vector3().fromArray(center);
  if (room) {
    const g = new THREE.BoxGeometry(...room.size);
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(room.radiance, room.radiance, room.radiance), side: THREE.BackSide });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(0, room.size[1] / 2 - center[1], 0);
    scene.add(mesh);
    disposables.push(g, m);
  }
  for (const p of panels) {
    const g = new THREE.PlaneGeometry(p.size[0], p.size[1]);
    const col = p.color ?? [1, 1, 1];
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(col[0] * p.radiance, col[1] * p.radiance, col[2] * p.radiance), side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.fromArray(p.position).sub(off);
    mesh.lookAt(new THREE.Vector3().fromArray(p.lookAt ?? center).sub(off));
    scene.add(mesh);
    disposables.push(g, m);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, sigma, 0.05, 100);
  pmrem.dispose();
  for (const d of disposables) d.dispose();
  return rt.texture;
}

/**
 * Separates the env's diffuse part from its specular: iblIrradiance *= k (0–1), reflections unchanged.
 * Use when the env contains softbox panels whose diffuse light already comes from a shadow-casting spot: otherwise
 * light is counted twice and the env fills in and washes out the shadow. k ≈ 0.2–0.4 keeps a little room bounce.
 * Patches a string in the lights_fragment_maps chunk (stable r15x–r17x); if the patch fails it warns instead of silently going wrong.
 * Call again after applyClay (clay materials are new materials).
 */
export function patchEnvDiffuse(THREE, root, k = 0.3) {
  const done = new Set();
  const uniform = { value: k };
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || done.has(m) || !(m.isMeshStandardMaterial)) continue;
      done.add(m);
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        prev?.call(m, sh, r);
        sh.uniforms.uEnvDiffuse = uniform;
        const from = 'iblIrradiance += getIBLIrradiance( geometryNormal );';
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace(from, 'iblIrradiance += uEnvDiffuse * getIBLIrradiance( geometryNormal );'))
          .replace('void main() {', 'uniform float uEnvDiffuse;\nvoid main() {');
        if (!THREE.ShaderChunk.lights_fragment_maps.includes(from)) console.warn('patchEnvDiffuse: patch target string not found, check the Three.js version');
      };
      const prevKey = m.customProgramCacheKey?.bind(m);
      m.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|envDiffuse';
      m.needsUpdate = true;
    }
  });
  return uniform; // set uniform.value = 0.5 etc. to tune at runtime
}

/**
 * Support-surface AO: env and hemisphere light know nothing about occlusion, so the underside of an object on a table
 * still receives light "from below" through the table — a bright rim right at the base (the contact shadow darkens only
 * the table, not the object's underside).
 * Patches the materials of `objects`: indirect light (diffuse and specular) is multiplied by
 *   occ = 1 − (1 − smoothstep(0, radius, h)) · (0.5 + 0.5·(−n.y))       h = height above the support plane y = planeY
 * Near the support, downward faces go fully dark, vertical faces half; above `radius` nothing changes.
 * Apply only to objects RESTING ON the support (not the support itself or table legs). Call after applyClay.
 */
export function supportAO(THREE, objects, { planeY = 0, radius = 0.05, strength = 1 } = {}) {
  const uniforms = { uSupY: { value: planeY }, uSupR: { value: radius }, uSupK: { value: strength } };
  const done = new Set();
  for (const root of objects) root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || done.has(m) || !(m.isMeshStandardMaterial || m.isMeshPhongMaterial || m.isMeshLambertMaterial)) continue;
      done.add(m);
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        prev?.call(m, sh, r);
        Object.assign(sh.uniforms, uniforms);
        sh.vertexShader = sh.vertexShader
          .replace('void main() {', 'varying vec3 vSupW; varying vec3 vSupN;\nvoid main() {')
          .replace('#include <project_vertex>', '#include <project_vertex>\n'
            + 'mat4 supM = modelMatrix;\n#ifdef USE_INSTANCING\n supM = modelMatrix * instanceMatrix;\n#endif\n'
            + 'vSupW = (supM * vec4(transformed, 1.0)).xyz; vSupN = normalize(mat3(supM) * objectNormal);');
        sh.fragmentShader = sh.fragmentShader
          .replace('void main() {', 'uniform float uSupY, uSupR, uSupK; varying vec3 vSupW; varying vec3 vSupN;\nvoid main() {')
          .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n'
            + '{ float h = vSupW.y - uSupY; float occ = 1.0 - uSupK * (1.0 - smoothstep(0.0, uSupR, h)) * (0.5 + 0.5 * clamp(-normalize(vSupN).y, 0.0, 1.0));\n'
            + '  reflectedLight.indirectDiffuse *= occ; reflectedLight.indirectSpecular *= occ; }');
      };
      const prevKey = m.customProgramCacheKey?.bind(m);
      m.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|supportAO';
      m.needsUpdate = true;
    }
  });
  return uniforms;
}

// ---------------------------------------------------------------------------------------------------------------
// 5. Accumulation: soft shadows from source size + anti-aliasing, for static scenes
// ---------------------------------------------------------------------------------------------------------------

const FS_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/**
 * Color grade for PRESENTATION images, after tone mapping and sRGB encoding (place AFTER OutputPass):
 *   composer.addPass(new ShaderPass(GRADE_SHADER)); pass.uniforms.contrast.value = 0.35;
 * S-curve on brightness (gradeCurve in light-units.js), hue preserved; saturation scales chroma.
 * Not for the test room or clay renders (evaluation must stay neutral). Accumulator has an equivalent grade option.
 */
const GRADE_GLSL = `vec3 tbGrade(vec3 c, float k, float sat) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float x = clamp(l, 0.0, 1.0);
  float g = x + k * (x * x * (3.0 - 2.0 * x) - x);
  c *= l > 1e-4 ? g / l : 1.0;
  float l2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return clamp(mix(vec3(l2), c, sat), 0.0, 1.0);
}`;
export const GRADE_SHADER = {
  uniforms: { tDiffuse: { value: null }, contrast: { value: 0.35 }, saturation: { value: 1.0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform sampler2D tDiffuse; uniform float contrast, saturation; varying vec2 vUv;\n' + GRADE_GLSL
    + '\nvoid main(){ vec4 c = texture2D(tDiffuse, vUv); gl_FragColor = vec4(tbGrade(c.rgb, contrast, saturation), c.a); }',
};

/**
 * Filters NaN/Inf and clamps HDR values — place RIGHT AFTER RenderPass, before bloom:
 *   composer.addPass(new ShaderPass(NAN_GUARD_SHADER));
 * A single NaN pixel (pow with a negative base, smoothstep with reversed edges... — undefined in the GLSL spec; real GPUs
 * return NaN, SwiftShader does not) gets smeared across the whole screen by bloom and turns the frame black.
 */
export const NAN_GUARD_SHADER = {
  uniforms: { tDiffuse: { value: null }, maxValue: { value: 64 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform sampler2D tDiffuse; uniform float maxValue; varying vec2 vUv;'
    + 'void main(){ vec4 c = texture2D(tDiffuse, vUv); if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0);'
    + ' gl_FragColor = vec4(min(c.rgb, vec3(maxValue)), c.a); }',
};

/**
 * Static scene, still camera: each frame moves the light to a point on the light source's surface (Halton sequence)
 * and jitters the camera by under a pixel, renders into an HDR target and averages. After N samples: true penumbra
 * (widening with distance to the blocker), smooth edges.
 *
 *   const acc = new Accumulator(THREE, renderer, scene, camera, { lights: [{ light: key, size: [0.9, 0.6] }] });
 *   controls.addEventListener('change', () => acc.motion());   // whenever the camera/objects change
 *   function frame() { requestAnimationFrame(frame); controls.update(); acc.render(); }
 *
 * WHILE THE CAMERA MOVES (otherwise shadows flicker for a while before settling, and shadow edges alias in motion):
 * - While moving, and for `settleMs` after the last motion() (OrbitControls with damping keeps sending 'change' for many
 *   frames after release): draw only the MOTION FRAME — light at center, MSAA target (`msaa` samples), PCF shadows with
 *   `motionRadius`. Stable, no flicker, no jagged edges.
 * - Accumulate SILENTLY only after standing still long enough; the screen keeps showing the motion frame until
 *   `showAfter` samples, then BLENDS GRADUALLY to the accumulated image (done at maxSamples, no faster than fadeMs).
 *   Never show the average of the first 2–3 samples (a few offset shadows jumping each frame — that is the "flicker").
 * - The motion frame has harder shadows than the accumulated one. Scenes that need soft shadows even while the camera
 *   moves (showcase, tight rooms) use per-pixel PCSS-style soft shadows with TEMPORALLY STABLE samples (shadows-soft.md §7);
 *   accumulation then only adds anti-aliasing.
 *
 * DirectionalLight (sun): size = 2·distance·tan(0.27°) ≈ 0.0093·distance (0.53° angular diameter).
 * Requires renderer.shadowMap.autoUpdate = false (this class sets needsUpdate when it moves lights).
 * Each sample must be blurred enough to fill the gap between neighboring light positions, or the penumbra shows banding
 * (16 samples, shadow.radius 1 → visible bands; 16 samples + radius 4 → nearly smooth; 48 samples + radius 2 → smooth).
 * Use PCFShadowMap (radius takes effect; PCFSoftShadowMap ignores radius).
 * MOVING LIGHTS (lights: [...]) is for the VIDEO profile only (every frame static): in interactive scenes the shadow
 * shape changes while the camera moves — it turns into a dark block, then redraws a moment later.
 * Interactive scenes: lights: [] (anti-aliasing only); soft shadows for static scenes via bakePlanarShadows (§5c).
 *
 * With PCSS (§5b): lights: [] (PCSS is already soft), onSample: (i) => pcss.seed.value = i,
 * onMotion: () => pcss.seed.value = 0 — when still, each sample rotates the sampling disk to a new angle; the average is smooth.
 */
export class Accumulator {
  constructor(THREE, renderer, scene, camera, {
    lights = [], maxSamples = 64, jitterAA = true, settleMs = 250, showAfter = 4, fadeMs = 400, msaa = 4, motionRadius = null,
    onSample = null, onMotion = null, grade = null,
  } = {}) {
    Object.assign(this, { THREE, renderer, scene, camera, lights, maxSamples, jitterAA, settleMs, showAfter, fadeMs, motionRadius, onSample, onMotion });
    this.settleStart = 0;
    for (const e of lights) e.radius = e.light.shadow.radius;
    this.n = 0;
    this.lastMotion = -Infinity;
    this.hasMotionFrame = false;
    this.lightsAtCentre = false;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const opts = { type: THREE.HalfFloatType, depthBuffer: false };
    this.rtCur = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 0 });
    this.rtMotion = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: msaa });
    this.rtA = new THREE.WebGLRenderTarget(size.x, size.y, opts);
    this.rtB = new THREE.WebGLRenderTarget(size.x, size.y, opts);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene();
    this.quadScene.add(this.quad);
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.blend = new THREE.ShaderMaterial({
      uniforms: { tPrev: { value: null }, tCur: { value: null }, w: { value: 1 } },
      vertexShader: FS_VERT,
      // Filter NaN/Inf in the new sample, and drop the old image entirely when w = 1: NaN × 0 is still NaN, so mix()
      // cannot clear a NaN pixel stuck in the accumulated image — not even reset would.
      fragmentShader: 'uniform sampler2D tPrev, tCur; uniform float w; varying vec2 vUv;'
        + 'void main(){ vec4 c = texture2D(tCur, vUv); if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0);'
        + ' c.rgb = min(c.rgb, vec3(64.0));'
        + ' gl_FragColor = w >= 1.0 ? c : mix(texture2D(tPrev, vUv), c, w); }',
      depthTest: false, depthWrite: false, toneMapped: false,
    });
    // Tone mapping + sRGB encoding apply only when drawing to the screen (render target null) — r15x+.
    this.out = new THREE.ShaderMaterial({
      // grade: { contrast, saturation } — color grade for presentation images, after tone mapping (GRADE_SHADER); null = neutral
      uniforms: { tMotion: { value: null }, tAcc: { value: null }, t: { value: 0 },
        gradeOn: { value: grade ? 1 : 0 }, contrast: { value: grade?.contrast ?? 0 }, saturation: { value: grade?.saturation ?? 1 } },
      vertexShader: FS_VERT,
      fragmentShader: 'uniform sampler2D tMotion, tAcc; uniform float t, gradeOn, contrast, saturation; varying vec2 vUv;\n' + GRADE_GLSL
        + '\nvoid main(){ gl_FragColor = mix(texture2D(tMotion, vUv), texture2D(tAcc, vUv), t);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n'
        + 'if (gradeOn > 0.5) gl_FragColor.rgb = tbGrade(gl_FragColor.rgb, contrast, saturation);\n}',
      depthTest: false, depthWrite: false,
    });
  }

  /**
   * Blend factor toward the accumulated image: 0 until showAfter samples, 1 at maxSamples, and no faster than fadeMs.
   * The motion frame has hard shadows (light at center), the accumulated one soft: blending evenly and slowly makes
   * the shadows appear to soften, with no jump or flicker.
   */
  get blendT() {
    const a = this.showAfter, b = Math.max(a + 1, this.maxSamples);
    const bySamples = Math.min(1, Math.max(0, (this.n - a) / (b - a)));
    const byTime = this.fadeMs > 0 ? Math.min(1, Math.max(0, (performance.now() - this.settleStart) / this.fadeMs)) : 1;
    return Math.min(bySamples, byTime);
  }

  get converged() { return this.n >= this.maxSamples && this.blendT >= 1; }

  /** Call whenever the camera or objects change (including the 'change' events from damping). */
  motion() { this.lastMotion = performance.now(); this.n = 0; }

  /** Instant scene change (jump to a preset view, switch preset): same as motion(). */
  reset() { this.motion(); }

  setSize(w, h) {
    for (const rt of [this.rtCur, this.rtMotion, this.rtA, this.rtB]) rt.setSize(w, h);
    this.hasMotionFrame = false;
    this.reset();
  }

  _centreLights() {
    if (this.lightsAtCentre) return;
    for (const e of this.lights) e.light.shadow.radius = this.motionRadius ?? e.radius;
    if (this.lights.length) this.renderer.shadowMap.needsUpdate = true;
    this.lightsAtCentre = true;
  }

  _renderMotionFrame() {
    this._centreLights();
    this.onMotion?.();
    this.renderer.setRenderTarget(this.rtMotion);
    this.renderer.render(this.scene, this.camera);
    this.hasMotionFrame = true;
  }

  _show(t) {
    this.quad.material = this.out;
    this.out.uniforms.tMotion.value = this.rtMotion.texture;
    this.out.uniforms.tAcc.value = this.rtA.texture;
    this.out.uniforms.t.value = t;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCam);
  }

  /** Draws one step; returns true once converged (then it only redraws the existing image, nearly free). */
  render() {
    const { THREE, renderer, scene, camera } = this;
    const moving = performance.now() - this.lastMotion < this.settleMs;
    if (moving || !this.hasMotionFrame) {
      this.n = 0;
      this._renderMotionFrame();
      if (moving) { this._show(0); return false; }
    }
    if (this.n === 0) this.settleStart = performance.now();
    if (this.n < this.maxSamples) {
      const i = this.n + 1;
      const saved = [];
      for (const e of this.lights) {
        const L = e.light;
        const to = new THREE.Vector3().subVectors(L.target.position, L.position).normalize();
        const right = new THREE.Vector3().crossVectors(to, Math.abs(to.y) > 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0)).normalize();
        const up = new THREE.Vector3().crossVectors(right, to);
        saved.push([L, L.position.clone()]);
        L.shadow.radius = e.radius;
        L.position.addScaledVector(right, (halton(i, 2) - 0.5) * e.size[0]).addScaledVector(up, (halton(i, 3) - 0.5) * e.size[1]);
        L.updateMatrixWorld();
      }
      this.lightsAtCentre = false;
      if (this.lights.length) renderer.shadowMap.needsUpdate = true;
      this.onSample?.(i);
      const sz = renderer.getDrawingBufferSize(new THREE.Vector2());
      if (this.jitterAA && camera.setViewOffset) {
        camera.setViewOffset(sz.x, sz.y, halton(i, 5) - 0.5, halton(i, 7) - 0.5, sz.x, sz.y);
      }
      renderer.setRenderTarget(this.rtCur);
      renderer.render(scene, camera);
      if (camera.clearViewOffset) camera.clearViewOffset();
      for (const [L, p] of saved) { L.position.copy(p); L.updateMatrixWorld(); }

      this.blend.uniforms.tPrev.value = this.rtA.texture;
      this.blend.uniforms.tCur.value = this.rtCur.texture;
      this.blend.uniforms.w.value = 1 / (this.n + 1);
      this.quad.material = this.blend;
      renderer.setRenderTarget(this.rtB);
      renderer.render(this.quadScene, this.quadCam);
      [this.rtA, this.rtB] = [this.rtB, this.rtA];
      this.n++;
    }
    this._show(this.blendT);
    return this.converged;
  }

  dispose() {
    for (const o of [this.rtCur, this.rtMotion, this.rtA, this.rtB, this.blend, this.out, this.quad.geometry]) o.dispose();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 5b. PCSS: per-pixel soft shadows by blocker distance, stable while the camera moves
// ---------------------------------------------------------------------------------------------------------------

/*
 * Real shadows are sharp at the base and blur with distance to the blocker (penumbraWidth). PCSS (Fernando 2005,
 * "Percentage-Closer Soft Shadows") does that in one frame: (1) search for blockers around the point and average their
 * depth zB; (2) penumbra width = (zR − zB)·source_angle; (3) PCF filter with that width. Written for scenewright.
 *
 * Why: accumulation is soft only while the camera is still, and shadows go hard while orbiting; long golden-hour
 * shadows stay sharp instead of fading with distance; soft shadows from per-frame noise break into grain as soon as
 * the camera moves.
 *
 * Temporally stable: NO noise. Each sample is a tent filter whose grid step equals the spacing between samples
 * (power-of-two steps, blending two levels like mipmaps), so the result varies smoothly with position — no grain, rings
 * or ripples, nothing to shimmer while the camera moves. When still, the Accumulator rotates the sample disk by seed
 * per sample → even smoother.
 *
 * Limits: DirectionalLight only (sun; a softbox at product-shot distance counts as a source with angle = size/distance,
 * intensity in lux at the product). SpotLight/PointLight stay PCF. No dFdx/dFdy inside getShadow (it runs in a branch —
 * derivatives there are undefined, exactly the kind of bug that turns the whole screen black on real GPUs): the receiver
 * depth gradient (against self-shadowing) is computed at the start of the lighting block and passed in (by patching the
 * directional light's getShadow call).
 * Written for Three.js r170 (RGBA-packed shadow depth, 6-parameter getShadow); other versions: check — installPCSS
 * throws if it cannot patch.
 */
const PCSS_GLSL = (blocker, filter, maxUV) => `
uniform float tbPcssSeed;
// "Tent" (bilinear) filter with GRID STEP = spacing between samples, not 1 texel: as an object edge slides past, the
// contribution moves smoothly from one sample to the next. With a 1-texel step each sample goes 0→1 within one texel →
// each sample draws a contour line and 16 spiral samples form ring streaks around the shadow; random rotation to erase
// the rings gives grain. A wide enough tent needs no noise.
vec2 tbBlockerTent(sampler2D sm, vec2 uv, float zMax, vec2 size, float stepTx) {
  vec2 t = uv * size / stepTx - 0.5; vec2 f = fract(t); vec2 b = (floor(t) + 0.5) * stepTx / size; vec2 d = vec2(stepTx) / size;
  float d00 = unpackRGBAToDepth(texture2D(sm, b)), d10 = unpackRGBAToDepth(texture2D(sm, b + vec2(d.x, 0.0)));
  float d01 = unpackRGBAToDepth(texture2D(sm, b + vec2(0.0, d.y))), d11 = unpackRGBAToDepth(texture2D(sm, b + d));
  vec4 w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y)
         * step(vec4(d00, d10, d01, d11), vec4(zMax));
  return vec2(dot(w, vec4(d00, d10, d01, d11)), w.x + w.y + w.z + w.w); // (Σ w·d, Σ w)
}
float tbCmpTent(sampler2D sm, vec2 uv, float z, vec2 size, float stepTx) {
  vec2 t = uv * size / stepTx - 0.5; vec2 f = fract(t); vec2 b = (floor(t) + 0.5) * stepTx / size; vec2 d = vec2(stepTx) / size;
  float a00 = texture2DCompare(sm, b, z), a10 = texture2DCompare(sm, b + vec2(d.x, 0.0), z);
  float a01 = texture2DCompare(sm, b + vec2(0.0, d.y), z), a11 = texture2DCompare(sm, b + d, z);
  return mix(mix(a00, a10, f.x), mix(a01, a11, f.x), f.y);
}
// Grid step is a power of two only, blending two adjacent levels (like mipmaps): a step that varies CONTINUOUSLY with
// per-pixel penumbra width stretches the grid in space → moire parallel to shadow edges while the camera moves.
vec2 tbBlockerTentL(sampler2D sm, vec2 uv, float zMax, vec2 size, float stepTx) {
  float L = log2(max(stepTx, 1.0)); float l0 = floor(L); float s0 = exp2(l0);
  return mix(tbBlockerTent(sm, uv, zMax, size, s0), tbBlockerTent(sm, uv, zMax, size, 2.0 * s0), L - l0);
}
float tbCmpTentL(sampler2D sm, vec2 uv, float z, vec2 size, float stepTx) {
  float L = log2(max(stepTx, 1.0)); float l0 = floor(L); float s0 = exp2(l0);
  return mix(tbCmpTent(sm, uv, z, size, s0), tbCmpTent(sm, uv, z, size, 2.0 * s0), L - l0);
}
// Receiver depth gradient in shadow-map UV (receiver plane depth bias, Isidoro 2006). Computed at the START of the
// lighting block, where control flow is still uniform — dFdx/dFdy inside a branch (getShadow) is undefined.
vec2 tbReceiverPlane(vec4 sc) {
  vec3 p = sc.xyz / sc.w;
  vec3 dx = dFdx(p), dy = dFdy(p);
  float det = dx.x * dy.y - dx.y * dy.x;
  if (abs(det) < 1e-14) return vec2(0.0);
  vec2 g = vec2(dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z) / det;
  float gl = length(g);
  return gl > 50.0 ? g * (50.0 / gl) : g; // object edges, surfaces nearly parallel to the rays: clamp
}
float tbPCSS(sampler2D sm, vec2 size, float intensity, float bias, float radius, vec4 sc, vec2 g) {
  sc.xyz /= sc.w;
  sc.z += bias;
  if (sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z > 1.0) return 1.0;
  float m = floor(radius / 1000.0);
  float ang = m / 1000.0;                   // source angle (rad)
  float c = max(radius - 1000.0 * m, 1e-3); // frustum width / (far − near)
  float zR = sc.z;
  // SMALL self-shadowing threshold (~0.5 texel by slope): a wide one (1.5 texels) misses the bottom of a sphere touching
  // the table → bright ring around the contact. Light bias + receiver plane (g) handle the rest.
  float eps = (0.5 * length(g) + 0.25) / size.x;
  // Rotation: changes with seed only while accumulating (still). Seed 0 → fixed samples, no noise.
  float rot = tbPcssSeed * 2.39996323;
  float cr = cos(rot), sr = sin(rot);
  // 1) blocker search: compare against receiver depth AT THE SAMPLE POSITION (zR + g·o); tent filter by sample spacing
  float searchUV = clamp(zR * ang / c, 2.0 / size.x, ${maxUV.toFixed(4)});
  float stepB = max(1.0, searchUV * size.x * 1.6 / sqrt(${blocker}.0));
  float sumB = 0.0, nB = 0.0;
  for (int i = 0; i < ${blocker}; i++) {
    float fi = float(i) + 0.5;
    float r = sqrt(fi / ${blocker}.0) * searchUV;
    float a = fi * 2.39996323;
    vec2 o = r * vec2(cos(a) * cr - sin(a) * sr, sin(a) * cr + cos(a) * sr);
    vec2 bw = tbBlockerTentL(sm, sc.xy + o, zR + dot(g, o) - eps, size, stepB);
    sumB += bw.x; nB += bw.y;
  }
  if (nB < 0.01) return 1.0;
  float zB = sumB / nB;
  // 2) penumbra width from blocker distance; 3) tent filter by sample spacing
  float pen = clamp((zR - zB) * ang / c, 1.0 / size.x, ${maxUV.toFixed(4)});
  float stepF = max(1.0, pen * size.x * 1.6 / sqrt(${filter}.0));
  float lit = 0.0;
  for (int i = 0; i < ${filter}; i++) {
    float fi = float(i) + 0.5;
    float r = sqrt(fi / ${filter}.0) * pen;
    float a = fi * 2.39996323;
    vec2 o = r * vec2(cos(a) * cr - sin(a) * sr, sin(a) * cr + cos(a) * sr);
    lit += tbCmpTentL(sm, sc.xy + o, zR + dot(g, o) - eps, size, stepF);
  }
  return mix(1.0, lit / ${filter}.0, intensity);
}
`;

/**
 * Installs PCSS into Three.js shader chunks. CALL ONCE, BEFORE the first render (before materials compile).
 * samples: filter samples (light 9, showcase 12–16; each sample is 8 reads: a 2×2 tent at two levels); blocker:
 * blocker-search samples (9); maxUV: max penumbra width in shadow-map UV (0.1 = 10% of the shadow frustum).
 * Returns { seed } — a shared uniform, attached to materials with pcssAttachSeed and changed via Accumulator.onSample.
 */
export function installPCSS(THREE, { samples = 9, blocker = 9, maxUV = 0.1 } = {}) {
  const SC = THREE.ShaderChunk;
  const callFrom = 'getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] )';
  const callTo = '( directionalLightShadow.shadowRadius >= 1000.0 ? tbPCSS( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ], tbDzDuv[ i ] ) : ' + callFrom + ' )';
  // receiver gradient for every shadowed directional light, computed at the start of the lighting block (uniform flow)
  const beginFrom = 'vec3 geometryNormal = normal;';
  const beginTo = beginFrom + '\n#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0\nvec2 tbDzDuv[ NUM_DIR_LIGHT_SHADOWS ];\n#pragma unroll_loop_start\nfor ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {\n\ttbDzDuv[ i ] = tbReceiverPlane( vDirectionalShadowCoord[ i ] );\n}\n#pragma unroll_loop_end\n#endif';
  const anchor = 'vec2 texture2DDistribution( sampler2D shadow, vec2 uv ) {';
  if (!SC.lights_fragment_begin.includes(callFrom) || !SC.lights_fragment_begin.includes(beginFrom) || !SC.shadowmap_pars_fragment.includes(anchor)) {
    throw new Error('installPCSS: shader chunks differ from r170, cannot patch — check the Three.js version');
  }
  if (!SC.shadowmap_pars_fragment.includes('tbPCSS')) {
    SC.shadowmap_pars_fragment = SC.shadowmap_pars_fragment.replace(anchor, PCSS_GLSL(blocker, samples, maxUV) + anchor);
    SC.lights_fragment_begin = SC.lights_fragment_begin.replace(callFrom, callTo).replace(beginFrom, beginTo);
  }
  return { seed: { value: 0 } };
}

/**
 * Enables PCSS on a DirectionalLight. angle: source angle (rad) — sun 0.0093; softbox: size / distance.
 * Call again after every shadow frustum change (fitShadow does it automatically if PCSS is on).
 */
export function setPCSS(light, angle) {
  if (!light.isDirectionalLight) throw new Error('setPCSS: DirectionalLight only');
  light.userData.pcssAngle = angle;
  const cam = light.shadow.camera;
  const width = Math.max(cam.right - cam.left, cam.top - cam.bottom);
  light.shadow.radius = pcssEncode(angle, width, cam.far - cam.near);
  return light.shadow.radius;
}

/**
 * Attaches the seed uniform to materials under `root` (so the Accumulator rotates samples when still). Unattached
 * materials still use PCSS, just with seed = 0 (fixed pattern, no extra smoothing when accumulating). Call again after applyClay.
 */
export function pcssAttachSeed(root, seed) {
  const done = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || done.has(m) || m.isShaderMaterial || m.isMeshBasicMaterial) continue;
      done.add(m);
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => { prev?.call(m, sh, r); sh.uniforms.tbPcssSeed = seed; };
      const prevKey = m.customProgramCacheKey?.bind(m);
      m.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|pcssSeed';
      m.needsUpdate = true;
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------
// 5c. Bake soft shadows onto receiving planes — showcase profile, static scenes
// ---------------------------------------------------------------------------------------------------------------

/*
 * Shadows must be CONSISTENT: unchanged while the camera moves and matching the object's shape. On an integrated-GPU laptop:
 *   - accumulation (moving the light every frame): the shadow turns into a dark block while the camera moves, then redraws;
 *   - PCSS with a large nearby softbox: a cube's shadow smears badly, a cylinder's shadow nearly disappears.
 * In a static scene shadows do not depend on the camera: compute soft shadows ONCE into a texture on the large receivers
 * (tabletop, floor, walls, backdrop), using the same accumulation (move the light across the source, average) but in the
 * plane's space instead of screen space. At runtime, on that surface, the key light's shadow is read from the texture;
 * elsewhere (object bodies, table edges) the regular shadow map is used — also camera-independent.
 * Limits: FLAT receivers only (hilly terrain: not yet); re-bake when objects/lights change; the key light is the first
 * shadowed light (index 0) of its type (SpotLight or DirectionalLight).
 */
const BAKE_PARS = `
#if defined( TB_BAKE_SPOT ) || defined( TB_BAKE_DIR )
uniform sampler2D tbBakeMap; uniform vec3 tbBakeO, tbBakeU, tbBakeV, tbBakeN; uniform float tbBakeTol;
float tbBakedOr(float fallback, vec3 posView, vec3 nView) {
  vec3 wp = (inverse(viewMatrix) * vec4(posView, 1.0)).xyz;
  vec3 wn = normalize(transpose(mat3(viewMatrix)) * nView);
  if (dot(wn, tbBakeN) < 0.8) return fallback;
  vec3 d = wp - tbBakeO;
  if (abs(dot(d, tbBakeN)) > tbBakeTol) return fallback;
  vec2 uv = vec2(dot(d, tbBakeU), dot(d, tbBakeV));
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return fallback;
  return texture2D(tbBakeMap, uv).r;
}
#endif
`;

/** Patches shader chunks so baked planes read the key light's shadow from a texture. Call once, before the first render. */
export function installShadowBake(THREE) {
  const SC = THREE.ShaderChunk;
  if (SC.shadowmap_pars_fragment.includes('tbBakedOr')) return;
  const anchor = 'vec2 texture2DDistribution( sampler2D shadow, vec2 uv ) {';
  const head = 'directLight.color *= ( directLight.visible && receiveShadow ) ? ';
  const src = SC.lights_fragment_begin;
  const wrap = (kindDefine, mapName) => {
    const i = src.indexOf(head + 'getShadow( ' + mapName);
    const j = src.indexOf(' : 1.0;', i);
    if (i < 0 || j < 0) throw new Error('installShadowBake: shader chunks differ from r170 — check the Three.js version');
    const expr = src.slice(i + head.length, j);
    return [src.slice(i, j + 7), `{ float tbSh = ( directLight.visible && receiveShadow ) ? ${expr} : 1.0;
		#if defined( ${kindDefine} ) && UNROLLED_LOOP_INDEX == 0
		if ( directLight.visible && receiveShadow ) tbSh = tbBakedOr( tbSh, geometryPosition, geometryNormal );
		#endif
		directLight.color *= tbSh; }`];
  };
  if (!SC.shadowmap_pars_fragment.includes(anchor)) throw new Error('installShadowBake: shader chunks differ from r170');
  const [fs, ts] = wrap('TB_BAKE_SPOT', 'spotShadowMap');
  let out = src.replace(fs, ts);
  // directional light: may already be patched by installPCSS (wrapped expression) — take the whole statement, keep the expression
  const k = out.indexOf(head, out.indexOf('directionalLightShadow = directionalLightShadows[ i ];'));
  const k2 = out.indexOf(' : 1.0;', k + head.length + 10);
  const lastColon = out.lastIndexOf(' : 1.0;', out.indexOf('\n', k));
  const end = lastColon > k ? lastColon : k2;
  const expr = out.slice(k + head.length, end);
  out = out.slice(0, k) + `{ float tbSh = ( directLight.visible && receiveShadow ) ? ${expr} : 1.0;
		#if defined( TB_BAKE_DIR ) && UNROLLED_LOOP_INDEX == 0
		if ( directLight.visible && receiveShadow ) tbSh = tbBakedOr( tbSh, geometryPosition, geometryNormal );
		#endif
		directLight.color *= tbSh; }` + out.slice(end + 7);
  SC.lights_fragment_begin = out;
  SC.shadowmap_pars_fragment = SC.shadowmap_pars_fragment.replace(anchor, BAKE_PARS + anchor);
}

/**
 * Bakes the key light's soft shadow onto receiving planes. Runs across many frames (does not freeze the page).
 *   light: SpotLight or DirectionalLight with castShadow (the FIRST shadowed light of its type).
 *   size: [w, h] of the source surface (m) — softbox; sun: ≈ 0.0093 × light→object distance for both axes.
 *   planes: [{ mesh, origin:[x,y,z], u:[...], v:[...], size:[W,H], res:[rx,ry] }] — origin is one corner of the plane,
 *     u, v are unit axes on the plane (normal = u × v must face the light/camera), size is its size (m).
 *     The mesh needs its OWN material (not shared with other objects). Call after applyClay and other patches.
 *   samples: number of light positions (default 128: baked once, so use many; with few samples tall objects' shadow tails fan out).
 *   pcfRadius: blur per sample (texels). perFrame: samples per frame. onProgress(0–1).
 *   bakeCamera: (DirectionalLight) { left, right, top, bottom, near, far } covering every receiver during the bake.
 * Returns a Promise; when done, the planes read shadows from the texture. Call installShadowBake before the first render.
 */
export async function bakePlanarShadows(THREE, renderer, scene, camera, {
  light, size = [0.5, 0.5], planes = [], samples = 128, perFrame = 8, pcfRadius = 3, bias = 0.0004, onProgress = null,
  bakeCamera = null,
} = {}) {
  const kind = light.isSpotLight ? 'TB_BAKE_SPOT' : 'TB_BAKE_DIR';
  // The runtime shadow frustum is usually tight around the object (sharp shadows); the bake needs one covering ALL
  // receivers (a table's shadow falling on the floor), so widen it during the bake and restore it after. Spot: focus = 1, wide near/far. Directional: bakeCamera.
  const sc0 = light.shadow.camera;
  const saved = { focus: light.shadow.focus, near: sc0.near, far: sc0.far, left: sc0.left, right: sc0.right, top: sc0.top, bottom: sc0.bottom };
  if (light.isSpotLight) { light.shadow.focus = 1; sc0.near = 0.05; sc0.far = 50; }
  if (bakeCamera) Object.assign(sc0, bakeCamera);
  sc0.updateProjectionMatrix();
  // Write BOTH SIDES into the shadow map during the bake. Three.js writes BACK faces by default: a sphere's bottom sits a few
  // mm above the table, so table points next to the contact count as unoccluded → a bright spot in the shadow right under the object.
  const sides = [];
  scene.traverse((o) => {
    if (!o.isMesh || !o.castShadow) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m && !sides.some(([mm]) => mm === m)) { sides.push([m, m.shadowSide]); m.shadowSide = THREE.DoubleSide; }
  });
  const tiny = new THREE.WebGLRenderTarget(1, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false;
  const qs = new THREE.Scene(); qs.add(quad);
  const qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mat = new THREE.ShaderMaterial({
    uniforms: { tShadow: { value: null }, uMat: { value: new THREE.Matrix4() }, uSize: { value: new THREE.Vector2() },
      uO: { value: new THREE.Vector3() }, uU: { value: new THREE.Vector3() }, uV: { value: new THREE.Vector3() },
      uN: { value: new THREE.Vector3() }, uW: { value: 1 }, uR: { value: pcfRadius }, uBias: { value: bias } },
    vertexShader: FS_VERT,
    fragmentShader: `#include <packing>
      uniform sampler2D tShadow; uniform mat4 uMat; uniform vec2 uSize; uniform vec3 uO, uU, uV, uN; uniform float uW, uR, uBias;
      varying vec2 vUv;
      void main(){
        vec3 p = uO + uU * vUv.x + uV * vUv.y + uN * 0.0015;
        vec4 sc = uMat * vec4(p, 1.0); sc.xyz /= sc.w;
        float vis = 1.0;
        if (sc.x >= 0.0 && sc.x <= 1.0 && sc.y >= 0.0 && sc.y <= 1.0 && sc.z <= 1.0) {
          vis = 0.0; vec2 t = uR / uSize;
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++)
            vis += step(sc.z - uBias, unpackRGBAToDepth(texture2D(tShadow, sc.xy + vec2(i, j) * t)));
          vis /= 9.0;
        }
        gl_FragColor = vec4(vec3(vis * uW), 1.0);
      }`,
    depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  quad.material = mat;
  const bakes = planes.map((pl) => {
    const rt = new THREE.WebGLRenderTarget(pl.res[0], pl.res[1], { type: THREE.HalfFloatType });
    const U = new THREE.Vector3().fromArray(pl.u).normalize(), V = new THREE.Vector3().fromArray(pl.v).normalize();
    return { pl, rt, O: new THREE.Vector3().fromArray(pl.origin), U, V, N: new THREE.Vector3().crossVectors(U, V).normalize() };
  });
  const prevTarget = renderer.getRenderTarget();
  const clear = renderer.getClearColor(new THREE.Color()), clearA = renderer.getClearAlpha();
  renderer.setClearColor(0x000000, 1);
  for (const b of bakes) { renderer.setRenderTarget(b.rt); renderer.clear(); }
  const base = light.position.clone();
  const to = new THREE.Vector3().subVectors(light.target.position, light.position).normalize();
  const right = new THREE.Vector3().crossVectors(to, Math.abs(to.y) > 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, to);
  for (let k = 0; k < samples; k++) {
    light.position.copy(base).addScaledVector(right, (halton(k + 1, 2) - 0.5) * size[0]).addScaledVector(up, (halton(k + 1, 3) - 0.5) * size[1]);
    light.updateMatrixWorld();
    renderer.shadowMap.needsUpdate = true;
    renderer.setRenderTarget(tiny);
    renderer.render(scene, camera); // updates shadow map + light.shadow.matrix
    const u = mat.uniforms;
    u.tShadow.value = light.shadow.map.texture; u.uMat.value.copy(light.shadow.matrix);
    u.uSize.value.copy(light.shadow.mapSize); u.uW.value = 1 / samples;
    // accumulate: autoClear OFF, otherwise the renderer clears the target before each draw and only the last sample remains
    const ac = renderer.autoClear; renderer.autoClear = false;
    for (const b of bakes) {
      u.uO.value.copy(b.O); u.uU.value.copy(b.U).multiplyScalar(b.pl.size[0]); u.uV.value.copy(b.V).multiplyScalar(b.pl.size[1]); u.uN.value.copy(b.N);
      renderer.setRenderTarget(b.rt); renderer.render(qs, qc);
    }
    renderer.autoClear = ac;
    if ((k + 1) % perFrame === 0) { onProgress?.((k + 1) / samples); renderer.setRenderTarget(prevTarget); await new Promise((r) => requestAnimationFrame(r)); }
  }
  light.position.copy(base); light.updateMatrixWorld();
  Object.assign(sc0, { near: saved.near, far: saved.far, left: saved.left, right: saved.right, top: saved.top, bottom: saved.bottom });
  light.shadow.focus = saved.focus; sc0.updateProjectionMatrix();
  for (const [m, side] of sides) m.shadowSide = side;
  renderer.shadowMap.needsUpdate = true;
  renderer.setRenderTarget(prevTarget); renderer.setClearColor(clear, clearA);
  tiny.dispose(); mat.dispose(); quad.geometry.dispose();
  for (const b of bakes) {
    const m = b.pl.mesh.material;
    m.defines = { ...(m.defines || {}), [kind]: '' };
    const uni = { tbBakeMap: { value: b.rt.texture }, tbBakeO: { value: b.O.clone() },
      tbBakeU: { value: b.U.clone().divideScalar(b.pl.size[0]) }, tbBakeV: { value: b.V.clone().divideScalar(b.pl.size[1]) },
      tbBakeN: { value: b.N.clone() }, tbBakeTol: { value: b.pl.tolerance ?? 0.005 } };
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => { prev?.call(m, sh, r); Object.assign(sh.uniforms, uni); };
    const prevKey = m.customProgramCacheKey?.bind(m);
    m.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|bake';
    m.needsUpdate = true;
    b.pl.mesh.userData.bakedShadow = b.rt;
  }
  onProgress?.(1);
  return bakes.map((b) => b.rt.texture);
}

// ---------------------------------------------------------------------------------------------------------------
// 6. Contact shadow baked once
// ---------------------------------------------------------------------------------------------------------------

/**
 * Contact shadow for objects on a flat support (table, floor): render from below the support looking up, darkness by
 * height above the support (darker when closer), blur, then apply it to a plane just above the support. This is what
 * makes an object "sit" on the table, which the key light's shadow map is too coarse to draw. Static scene: bake once;
 * re-bake if objects move.
 *
 * casters: Object3Ds that cast contact shadows (NOT including the support). center: [x, supportY, z].
 * width/depth: plane size (m). height: max height that still leaves a shadow (m). blur: blur radius (texels).
 * Returns a Mesh (with userData.noShadow set); add it to the scene.
 */
export function bakeContactShadow(THREE, renderer, scene, casters, {
  center = [0, 0, 0], width = 1, depth = 1, height = 0.25, res = 512, blur = 3, darkness = 1, opacity = 0.85, lift = 0.0005,
} = {}) {
  const rt = new THREE.WebGLRenderTarget(res, res, { type: THREE.HalfFloatType });
  const rtBlur = new THREE.WebGLRenderTarget(res, res, { type: THREE.HalfFloatType });
  const cam = new THREE.OrthographicCamera(-width / 2, width / 2, depth / 2, -depth / 2, 0, height);
  cam.position.set(center[0], center[1], center[2]);
  cam.rotation.x = Math.PI / 2; // look up
  cam.updateMatrixWorld();

  const occ = new THREE.ShaderMaterial({
    uniforms: { uY: { value: center[1] }, uH: { value: height }, uDark: { value: darkness } },
    vertexShader: 'uniform float uY; varying float vH; void main(){ vec4 p = vec4(position, 1.0);\n'
      + '#ifdef USE_INSTANCING\n p = instanceMatrix * p;\n#endif\n'
      + ' vec4 w = modelMatrix * p; vH = w.y - uY; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform float uH, uDark; varying float vH; void main(){ if (vH < -0.001) discard;'
      + ' float a = 1.0 - clamp(vH / uH, 0.0, 1.0); a = a * a * uDark; gl_FragColor = vec4(vec3(a), 1.0); }',
    side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });

  // show only the contact-shadow casters
  const keep = new Set();
  for (const c of casters) c.traverse((o) => keep.add(o));
  const hidden = [];
  scene.traverse((o) => {
    if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && !keep.has(o) && o.visible) { o.visible = false; hidden.push(o); }
  });
  const prev = { target: renderer.getRenderTarget(), override: scene.overrideMaterial, bg: scene.background, auto: renderer.shadowMap.autoUpdate };
  const clear = renderer.getClearColor(new THREE.Color());
  const clearA = renderer.getClearAlpha();
  scene.overrideMaterial = occ;
  scene.background = null;
  renderer.shadowMap.autoUpdate = false;
  renderer.setClearColor(0x000000, 1);
  renderer.setRenderTarget(rt);
  renderer.clear();
  renderer.render(scene, cam);
  scene.overrideMaterial = prev.override;
  scene.background = prev.bg;
  renderer.shadowMap.autoUpdate = prev.auto;
  for (const o of hidden) o.visible = true;

  // separable blur + fade the plane's edges so the square does not show
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const qs = new THREE.Scene();
  qs.add(quad);
  const qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const blurMat = new THREE.ShaderMaterial({
    uniforms: { t: { value: null }, dir: { value: new THREE.Vector2() }, edge: { value: 0 } },
    vertexShader: FS_VERT,
    fragmentShader: `uniform sampler2D t; uniform vec2 dir; uniform float edge; varying vec2 vUv;
      void main(){ float s = 0.0, ws = 0.0; float r = ${Math.max(1, Math.round(blur)).toFixed(1)};
        for (float i = -12.0; i <= 12.0; i += 1.0) { if (abs(i) > r * 2.0) continue;
          float w = exp(-0.5 * i * i / (r * r)); s += texture2D(t, vUv + dir * i).r * w; ws += w; }
        s /= ws;
        if (edge > 0.5) { vec2 e = min(vUv, 1.0 - vUv); s *= smoothstep(0.0, 0.08, min(e.x, e.y)); }
        gl_FragColor = vec4(vec3(s), 1.0); }`,
    depthTest: false, depthWrite: false, toneMapped: false,
  });
  quad.material = blurMat;
  blurMat.uniforms.t.value = rt.texture; blurMat.uniforms.dir.value.set(1 / res, 0); blurMat.uniforms.edge.value = 0;
  renderer.setRenderTarget(rtBlur); renderer.render(qs, qc);
  blurMat.uniforms.t.value = rtBlur.texture; blurMat.uniforms.dir.value.set(0, 1 / res); blurMat.uniforms.edge.value = 1;
  renderer.setRenderTarget(rt); renderer.render(qs, qc);
  renderer.setRenderTarget(prev.target);
  renderer.setClearColor(clear, clearA);
  rtBlur.dispose(); blurMat.dispose(); quad.geometry.dispose(); occ.dispose();

  // Receiver plane: alphaMap reads the G channel (vec3(a) was written). Axis flip as in the Three.js webgl_shadow_contact example.
  const geo = new THREE.PlaneGeometry(width, depth).rotateX(Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: rt.texture, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
  const plane = new THREE.Mesh(geo, mat);
  plane.scale.y = -1;
  plane.position.set(center[0], center[1] + lift, center[2]);
  plane.renderOrder = 1;
  plane.userData.noShadow = true;
  plane.userData.keepInClay = true; // contact shadow is lighting: keep it in clay renders
  plane.name = 'contact-shadow';
  plane.userData.dispose = () => { rt.dispose(); geo.dispose(); mat.dispose(); };
  return plane;
}

// ---------------------------------------------------------------------------------------------------------------
// 7. Image metering for ?check=1 — fills window.__check().light
// ---------------------------------------------------------------------------------------------------------------

/** Screen rectangle (normalized, origin top-left) bounding an Object3D. */
export function screenRect(THREE, object, camera) {
  const box = new THREE.Box3().setFromObject(object);
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  const v = new THREE.Vector3();
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera);
    const x = (v.x + 1) / 2, y = (1 - v.y) / 2;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(1, x1); y1 = Math.min(1, y1);
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

/**
 * Contact-shadow probe points: walk the support (y = planeY) from the object's base center toward the camera in `step`
 * meter steps, skipping points hidden from the camera by the object itself (or `occluders`) (raycast). The first visible
 * point lies just below the object's edge on screen — exactly where a light gap shows when the shadow is detached.
 * Returns { contact0: rect, contact1: rect, ... } (1-pixel canvas rects) to merge into meterCanvas regions.
 * Metering the screen bounding box does not work: its bottom lies below the contact, so the strip lands mid-shadow and misses the gap.
 */
export function contactProbes(THREE, object, camera, canvas, {
  planeY, n = 16, step = 0.005, occluders = [object], prefix = 'contact', maxDist = 0.3,
} = {}) {
  const box = new THREE.Box3().setFromObject(object);
  const c = box.getCenter(new THREE.Vector3());
  const y = (planeY ?? box.min.y) + 0.0005;
  const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const dir = new THREE.Vector3(camPos.x - c.x, 0, camPos.z - c.z).normalize();
  const ray = new THREE.Raycaster();
  const out = {};
  const W = canvas.width, H = canvas.height;
  let k = 0;
  for (let s = 0; s < maxDist && k < n; s += step) {
    const p = new THREE.Vector3(c.x + dir.x * s, y, c.z + dir.z * s);
    const to = p.clone().sub(camPos);
    const dist = to.length();
    ray.set(camPos, to.normalize());
    ray.far = dist - 0.001;
    if (ray.intersectObjects(occluders, true).length) continue; // occluded by the object
    const v = p.clone().project(camera);
    out[`${prefix}${k++}`] = { x: (v.x + 1) / 2, y: (1 - v.y) / 2, w: 1 / W, h: 1 / H };
  }
  return out;
}

/**
 * Meters region brightness on the displayed image. CALL RIGHT AFTER renderer.render(...) to the screen, in the same task
 * (no preserveDrawingBuffer needed). regions: { name: normalized rect }.
 * pairs: [[a, b, minStops, maxStops]] — checks "a is brighter than b within the stop range" (e.g. ['product','background',1,2]).
 * Regions named <prefix>0, <prefix>1, ... (from contactProbes) are gathered into a profile and checked with contactGap;
 * prefixes lists the prefixes to check (default ['contact']).
 * Returns an object to assign to __check().light: { regions, ratios, contacts, warnings }.
 */
export function meterCanvas(canvas, regions, { pairs = [], targets = {}, w = canvas.width, h = canvas.height, clipHiMax = 0.02, prefixes = ['contact'] } = {}) {
  const c = meterCanvas._c ?? (meterCanvas._c = document.createElement('canvas'));
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const out = { regions: {}, ratios: {}, contacts: {}, warnings: [] };
  out.regions.frame = regionStats(data, w, h);
  for (const [name, rect] of Object.entries(regions)) out.regions[name] = regionStats(data, w, h, rect);
  for (const [a, b, lo, hi] of pairs) {
    const ra = out.regions[a], rb = out.regions[b];
    if (!ra?.n || !rb?.n) { out.warnings.push(`missing region ${a} or ${b}`); continue; }
    const s = stops(Math.max(ra.meanLin, 1e-5), Math.max(rb.meanLin, 1e-5));
    out.ratios[`${a}/${b}`] = +s.toFixed(2);
    if (lo !== undefined && s < lo) out.warnings.push(`${a} is only ${s.toFixed(2)} stops brighter than ${b} (need ≥ ${lo})`);
    if (hi !== undefined && s > hi) out.warnings.push(`${a} is ${s.toFixed(2)} stops brighter than ${b} (need ≤ ${hi})`);
  }
  // targets: { region: { p95Min, p95Max, p05Max, meanMin, meanMax } } — e.g. a presentation image: the subject has real
  // highlights (p95 ≥ 0.75) and real darks (p05 ≤ 0.15). See units-exposure.md §6 and §10.
  for (const [name, tg] of Object.entries(targets)) {
    const r = out.regions[name];
    if (!r?.n) { out.warnings.push(`missing region ${name}`); continue; }
    const f = (v) => v.toFixed(2);
    if (tg.p95Min !== undefined && r.p95 < tg.p95Min) out.warnings.push(`${name}: highlights p95 ${f(r.p95)} < ${tg.p95Min} (no real highlights, image looks flat)`);
    if (tg.p95Max !== undefined && r.p95 > tg.p95Max) out.warnings.push(`${name}: p95 ${f(r.p95)} > ${tg.p95Max}`);
    if (tg.p05Max !== undefined && r.p05 > tg.p05Max) out.warnings.push(`${name}: shadows p05 ${f(r.p05)} > ${tg.p05Max} (no real darks)`);
    if (tg.meanMin !== undefined && r.mean < tg.meanMin) out.warnings.push(`${name}: mean brightness ${f(r.mean)} < ${tg.meanMin}`);
    if (tg.meanMax !== undefined && r.mean > tg.meanMax) out.warnings.push(`${name}: mean brightness ${f(r.mean)} > ${tg.meanMax}`);
  }
  for (const pre of prefixes) {
    const prof = [];
    for (let i = 0; out.regions[`${pre}${i}`]; i++) prof.push(out.regions[`${pre}${i}`].meanLin);
    if (prof.length < 3) continue;
    const g = contactGap(prof);
    out.contacts[pre] = { gap: g.gap, contactStops: +g.contactStops.toFixed(2), profile: prof.map((v) => +v.toFixed(4)) };
    if (g.gap) out.warnings.push(`${pre}: bright band between the object's base and its shadow (shadow not attached)`);
    if (g.contactStops > -0.3) out.warnings.push(`${pre}: base of the object is not darker than the support (missing contact shadow?)`);
  }
  for (const [name, r] of Object.entries(out.regions)) {
    if (/\d+$/.test(name) && prefixes.some((p) => name.startsWith(p))) continue;
    if (r.clipHi > clipHiMax) out.warnings.push(`${name}: ${(r.clipHi * 100).toFixed(1)}% pixels blown out`);
  }
  if (out.regions.frame.clipLo > 0.4) out.warnings.push(`frame: ${(out.regions.frame.clipLo * 100).toFixed(0)}% pixels crushed to black`);
  return out;
}
