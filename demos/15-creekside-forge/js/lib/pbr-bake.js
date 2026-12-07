// pbr-bake.js — GPU PBR material baking for Three.js (WebGL2), scenewright-materials. New code written for scenewright, free to use.
// Takes THREE as a parameter (no import), so it works with an import map, a bundle or inline. Written and tested with r170.
//
// A material = a GLSL function `void surf(vec2 uv, inout Surf s)` (uv ∈ [0,1) of one seamless tile). The baker:
//   1. draws surf into a 3-output render target (MRT): albedo (sRGB8, encoded by the hardware), ORM (AO, roughness,
//      metalness), 16-bit height split across two 8-bit channels;
//   2. runs a 3×3 Sobel pass (wrapping) into a normal map;
//   3. builds mipmaps on the GPU. Results STAY ON THE GPU: renderTarget.textures are used directly as maps, no readback.
// One step per frame (yielding with requestAnimationFrame), 256² first so the page shows at once, then full size;
// sizes above `tile` (default 512) are baked in tiles, one tile per frame (scissor), with mipmaps built only on the first
// and last tile; shaders are compiled ahead. The longest frame during baking is measured (stats().maxFrameMs).
// Why: in the moss-brick/rusted-steel example the GPU bake clearly won on quality but "loaded heavy and stuttered" because
// it read back to the CPU after each step and did everything in one task (bake-and-shade.md §3).
//
// Usage:
//   const baker = new PBRBaker(THREE, renderer, { quality: 'med' });
//   baker.define('steel', { surf: EXAMPLES.paintedMetal, tile: [1, 1], bump: 3, uniforms: { uPaint: [0.05, 0.18, 0.12] } });
//   const mat = baker.material('steel');           // MeshPhysicalMaterial; maps are assigned when baking finishes
//   await baker.bake();                              // 256² for every material, then full size
//   scaleUV(mesh.geometry, width_m / tile_m, height_m / tile_m);   // repeat in metres on each mesh
// Matching CPU version (Web Worker, testable in Node): matcore.js.

/** GLSL library: PCG3D hash, seamless gradient noise, fbm, Voronoi, scratches, damage masks. Same ideas as matcore.js. */
export const GLSL_NOISE = /* glsl */ `
uvec3 pcg3d(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 hash3(vec2 cell, float seed) {
  return vec3(pcg3d(uvec3(uvec2(ivec2(floor(cell + 0.5))), uint(int(seed) + 7919)))) * (1.0 / 4294967295.0);
}
float ss(float a, float b, float x) { return smoothstep(a, b, x); }
vec3 L(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }  // enter colour as sRGB, compute linear
float gdot(vec2 c, vec2 per, float seed, vec2 d) {
  float a = hash3(mod(c, per), seed).x * 6.2831853;
  return dot(vec2(cos(a), sin(a)), d);
}
// seamless gradient noise: p in grid cells, repeats after per cells; returns [0,1]
float gnoise(vec2 p, vec2 per, float seed) {
  vec2 i = floor(p), f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = gdot(i, per, seed, f);
  float b = gdot(i + vec2(1, 0), per, seed, f - vec2(1, 0));
  float c = gdot(i + vec2(0, 1), per, seed, f - vec2(0, 1));
  float d = gdot(i + vec2(1, 1), per, seed, f - vec2(1, 1));
  return clamp(0.5 + 0.7071 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y), 0.0, 1.0);
}
// seamless fbm over the tile uv ∈ [0,1): first octave has per periods, each octave doubles frequency and period
float fbm(vec2 uv, vec2 per, int oct, float seed) {
  float amp = 1.0, sum = 0.0, norm = 0.0;
  for (int o = 0; o < 8; o++) {
    if (o >= oct) break;
    sum += amp * (gnoise(uv * per, per, seed + float(o) * 101.0) - 0.5);
    norm += amp; amp *= 0.5; per *= 2.0;
  }
  return clamp(0.5 + sum / norm * 1.6, 0.0, 1.0);
}
// seamless Voronoi: returns (f1, f2, id)
vec3 voronoi(vec2 uv, vec2 per, float jitter, float seed) {
  vec2 p = uv * per, ip = floor(p);
  float f1 = 9.0, f2 = 9.0, id = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 c = mod(ip + vec2(i, j), per);
    vec3 h = hash3(c, seed);
    vec2 o = 0.5 + (h.xy - 0.5) * jitter;
    float d = length(ip + vec2(i, j) + o - p);
    if (d < f1) { f2 = f1; f1 = d; id = h.z; } else if (d < f2) f2 = d;
  }
  return vec3(f1, f2, id);
}
// scratches: per cells, each with a short segment at probability density, angle ± spread; returns [0,1]
float scratches(vec2 uv, float per, float density, float angle, float spread, float width, float seed) {
  vec2 p = uv * per, ip = floor(p);
  float m = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 c = mod(ip + vec2(i, j), vec2(per));
    vec3 h = hash3(c, seed), h2 = hash3(c, seed + 3.0);
    if (h.x > density) continue;
    float a = angle + (h.y - 0.5) * 2.0 * spread;
    vec2 d = p - (ip + vec2(i, j) + h2.xy);
    float along = dot(d, vec2(cos(a), sin(a)));
    float across = dot(d, vec2(-sin(a), cos(a)));
    float half_ = 0.45 * (0.5 + h2.z);
    if (abs(along) > half_) continue;
    float w = width * (1.0 - (along / half_) * (along / half_));
    m = max(m, 1.0 - ss(0.0, w, abs(across)));
  }
  return m;
}
// damage masks (weathering.md §3): returns (zone, chip, stain, run); increasing v = up
vec4 damage(vec2 uv, float amt, float seed) {
  float lo = fbm(uv, vec2(2.0), 4, seed + 1.0);
  float zone = ss(0.72 - amt * 0.25, 0.82 - amt * 0.2, lo);   // clustered: amt 0.45 → about 1/5 of the area
  vec2 warp = vec2(fbm(uv, vec2(8.0), 4, seed + 2.0), fbm(uv, vec2(8.0), 4, seed + 12.0)) - 0.5;
  vec3 c = voronoi(uv + warp * 0.07, vec2(20.0, 11.0), 1.0, seed + 3.0);
  float edge = (fbm(uv, vec2(32.0), 3, seed + 14.0) - 0.5) * 0.22;      // jagged, not round, chip edges
  float r0 = 0.08 + 0.3 * c.z * amt + edge;
  float big = (1.0 - ss(r0, r0 + 0.03, c.x)) * step(c.z, 0.35 + amt * 0.5);
  float small = 1.0 - ss(0.1, 0.14, voronoi(uv, vec2(48.0, 30.0), 0.9, seed + 4.0).x);
  float scr = scratches(uv, 20.0, 0.35, 0.4, 0.6, 0.03, seed + 5.0) * ss(0.4, 0.6, fbm(uv, vec2(6.0), 2, seed + 6.0));
  float chip = clamp(max(max(big, small * 0.8), scr) * zone, 0.0, 1.0);
  float stain = clamp(zone * ss(0.35, 0.18, c.x) * (1.0 - chip) * 0.8, 0.0, 1.0);
  float streak = fbm(uv, vec2(60.0, 1.0), 3, seed + 8.0);
  float above = 0.0;
  for (int k = 1; k <= 4; k++) {
    float f = voronoi(uv + warp * 0.07 + vec2(0.0, float(k) * 0.03), vec2(20.0, 11.0), 1.0, seed + 3.0).x;
    above = max(above, zone * (1.0 - ss(0.15, 0.3, f)) / float(k));
  }
  float run = clamp(above * ss(0.45, 0.75, streak) * (1.0 - chip), 0.0, 1.0);
  return vec4(zone, chip, stain, run);
}
`;

/** Example surf functions. Read them as layering patterns (weathering.md §10); write real materials per families-*.md. */
export const EXAMPLES = {
  // Painted metal with chips and rust. uniform: uPaint (linear paint colour). uWear drives the whole damage chain.
  paintedMetal: /* glsl */ `
uniform vec3 uPaint;
void surf(vec2 uv, inout Surf s) {
  vec4 d = damage(uv, uWear, uSeed);
  float mott = fbm(uv, vec2(3.0), 4, uSeed + 20.0);          // large-scale mottling
  float grain = fbm(uv, vec2(64.0), 3, uSeed + 21.0);        // fine grain
  vec3 rust = mix(L(0.30, 0.17, 0.10), L(0.55, 0.32, 0.18), grain);  // rust: orange-brown, not bright red
  vec3 steel = vec3(0.53, 0.51, 0.49);                        // iron F0
  float bare = d.y * ss(0.55, 0.75, fbm(uv, vec2(12.0), 3, uSeed + 22.0));
  s.albedo = uPaint * (0.9 + 0.2 * mott);
  s.rough = 0.42 + 0.12 * mott + 0.1 * grain;
  s.metal = 0.0;
  s.height = 0.6 + 0.01 * grain;
  s.albedo = mix(s.albedo, s.albedo * vec3(0.7, 0.55, 0.45), d.z);          // oxidation halo
  vec3 under = mix(rust, steel, bare);
  s.albedo = mix(s.albedo, under, d.y);
  s.rough = mix(s.rough, mix(0.9, 0.38, bare), d.y);
  s.metal = mix(0.0, 1.0, bare * d.y);
  s.height = mix(s.height, 0.5 + 0.06 * grain * (1.0 - bare), d.y);        // recessed by the paint thickness
  s.albedo = mix(s.albedo, rust * 0.85, d.w * 0.75);                         // rust streaks running down
  s.rough = mix(s.rough, 0.8, d.w * 0.5);
}`,
  // Neutral plane for testing light rigs: 18 % grey, roughness in horizontal bands (0.05 → 0.95) to show highlight width.
  roughnessRamp: /* glsl */ `
void surf(vec2 uv, inout Surf s) {
  float band = floor(uv.x * 6.0) / 5.0;
  s.albedo = vec3(0.18); s.rough = mix(0.05, 0.95, band); s.metal = step(0.5, uv.y);
  s.height = 0.5;
}`,
};

const VERT = /* glsl */ `
precision highp float;
in vec3 position; in vec2 uv;
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const fragSurf = (surf, extraUniforms) => /* glsl */ `
precision highp float; precision highp int;
in vec2 vUv;
layout(location = 0) out vec4 oAlbedo;
layout(location = 1) out vec4 oORM;
layout(location = 2) out vec4 oHeight;
uniform float uSeed; uniform float uWear;
${extraUniforms}
${GLSL_NOISE}
struct Surf { vec3 albedo; float height; float rough; float metal; float ao; };
${surf}
void main() {
  Surf s = Surf(vec3(0.5), 0.5, 0.8, 0.0, 1.0);
  surf(vUv, s);
  oAlbedo = vec4(clamp(s.albedo, 0.0, 1.0), 1.0);   // linear; the sRGB8 target lets the hardware encode
  oORM = vec4(clamp(s.ao, 0.0, 1.0), max(0.03, clamp(s.rough, 0.0, 1.0)), clamp(s.metal, 0.0, 1.0), 1.0);
  float h = clamp(s.height, 0.0, 1.0) * 255.0;
  oHeight = vec4(floor(h) / 255.0, fract(h), 0.0, 1.0); // 16 bit: integer part + fraction
}`;

const FRAG_NORMAL = /* glsl */ `
precision highp float; precision highp int;
in vec2 vUv;
out vec4 oNormal;
uniform sampler2D tHeight; uniform float uK; uniform float uAO;
float H(ivec2 p, ivec2 n) { vec2 t = texelFetch(tHeight, (p % n + n) % n, 0).rg; return t.r + t.g / 255.0; }
void main() {
  ivec2 n = textureSize(tHeight, 0), p = ivec2(gl_FragCoord.xy);
  float l = H(p + ivec2(-1, 0), n), r = H(p + ivec2(1, 0), n), d = H(p + ivec2(0, -1), n), u = H(p + ivec2(0, 1), n);
  float lu = H(p + ivec2(-1, 1), n), ru = H(p + ivec2(1, 1), n), ld = H(p + ivec2(-1, -1), n), rd = H(p + ivec2(1, -1), n);
  float gx = (r - l) * 0.5 + (ru + rd - lu - ld) * 0.25;
  float gy = (u - d) * 0.5 + (lu + ru - ld - rd) * 0.25;
  oNormal = vec4(normalize(vec3(-gx * uK, -gy * uK, 1.0)) * 0.5 + 0.5, 1.0);
}`;

const SIZES = { low: 512, med: 1024, high: 2048 };
const nextFrame = () => new Promise((r) => requestAnimationFrame(r));

export class PBRBaker {
  /** quality: 'low' (512) | 'med' (1024) | 'high' (2048); hero materials ×2, at most 4096. preview: size shown first. */
  // onAssign(name, material, size): called after every map assignment (preview, then full) — to add your own maps (clearcoatNormalMap...).
  // tile: tile size for large bakes (one tile per frame, so no long frames; runs without it had to add this themselves).
  constructor(THREE, renderer, { quality = 'med', preview = 256, onAssign = null, tile = 512 } = {}) {
    Object.assign(this, { THREE, renderer, quality, preview, onAssign, tile });
    this.defs = new Map();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.quad);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.normalMat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG_NORMAL,
      uniforms: { tHeight: { value: null }, uK: { value: 1 } },
    });
    this.st = { genMs: 0, maxFrameMs: 0, steps: 0 };
  }

  /**
   * surf: GLSL string defining `void surf(vec2 uv, inout Surf s)`, with uSeed, uWear and GLSL_NOISE available.
   * tile: [metres, metres] per repeat (recorded for scaleUV); bump: normal slope; uniforms: { name: number | [r,g,b] | [x,y] }.
   * size: texture size for this material only (ignores quality/hero), e.g. 4096 for a non-repeating board face, 512 for props.
   */
  define(name, { surf, tile = [1, 1], bump = 4, hero = false, seed = 1, wear = 0.4, uniforms = {}, displacement = false, size = null } = {}) {
    const T = this.THREE;
    const extra = Object.entries(uniforms).map(([k, v]) => {
      if (Array.isArray(v)) return `uniform vec${v.length} ${k};`;
      return `uniform float ${k};`;
    }).filter((s) => !surf.includes(s)).join('\n');
    const u = { uSeed: { value: seed }, uWear: { value: wear } };
    for (const [k, v] of Object.entries(uniforms)) u[k] = { value: Array.isArray(v) ? new (v.length === 3 ? T.Vector3 : T.Vector2)(...v) : v };
    const mat = new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: VERT, fragmentShader: fragSurf(surf, extra), uniforms: u });
    this.defs.set(name, { name, mat, tile, bump, hero, displacement, rt: null, nrt: null, size: 0, sizeOverride: size, materials: [] });
    return this;
  }

  /** A Three.js material using the maps of `name` (assigned when baking finishes). physical=false → MeshStandardMaterial. */
  material(name, { physical = true, ...params } = {}) {
    const T = this.THREE, d = this.defs.get(name);
    if (!d) throw new Error(`PBRBaker: '${name}' is not defined`);
    const m = new (physical ? T.MeshPhysicalMaterial : T.MeshStandardMaterial)({ roughness: 1, metalness: 1, ...params });
    m.name = name;
    d.materials.push(m);
    if (d.rt) this.#assign(d, m);
    return m;
  }

  #assign(d, m) {
    const [alb, orm, hgt] = d.rt.textures;
    const first = !m.map;
    m.map = alb; m.aoMap = orm; m.roughnessMap = orm; m.metalnessMap = orm; m.normalMap = d.nrt.texture;
    if (d.displacement) { m.displacementMap = hgt; if (first && m.displacementScale === 1) m.displacementScale = 0.01; }
    if (first) m.needsUpdate = true; // first maps: the shader program changes; later swaps do not need it
    this.onAssign?.(d.name, m, d.size);
  }

  #targets(size) {
    const T = this.THREE;
    const common = { depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, anisotropy: 4 };
    const rt = new T.WebGLRenderTarget(size, size, { ...common, count: 3 });
    rt.textures[0].colorSpace = T.SRGBColorSpace;          // albedo: SRGB8_ALPHA8, precision concentrated in the darks
    rt.textures[2].generateMipmaps = false;                 // 16-bit height: do not mix the two channels through mipmaps
    rt.textures[2].minFilter = T.NearestFilter; rt.textures[2].magFilter = T.NearestFilter;
    rt.textures.forEach((t) => { t.wrapS = t.wrapT = T.RepeatWrapping; });
    const nrt = new T.WebGLRenderTarget(size, size, common);
    return { rt, nrt };
  }

  // rect: [x, y, w, h] (texels) — draw only one tile (render-target scissor); the viewport still covers the texture so uv is right.
  #draw(mat, target, rect = null) {
    const r = this.renderer, prev = r.getRenderTarget(), prevXr = r.xr.enabled;
    r.xr.enabled = false;
    this.quad.material = mat;
    target.scissorTest = !!rect;
    if (rect) target.scissor.set(...rect);
    r.setRenderTarget(target); r.render(this.scene, this.cam);
    target.scissorTest = false;
    r.setRenderTarget(prev); r.xr.enabled = prevXr;
  }

  // Mipmaps are rebuilt after EVERY draw into a target. For tiled bakes, turn them off for the middle tiles and on only for
  // the first tile (the first draw, when Three.js allocates memory for all mip levels based on this flag) and the last.
  #mips(textures, on) { for (const t of textures) if (t.minFilter === this.THREE.LinearMipmapLinearFilter) t.generateMipmaps = on; }

  /** Bake in tile×tile pieces, one per frame (tick). Sizes ≤ tile are drawn once, like bakeOne. */
  async #bakeTiled(d, size, tick) {
    const n = Math.ceil(size / this.tile);
    if (n <= 1) { this.bakeOne(d.name, size); return; }
    const { rt, nrt } = this.#targets(size);
    const rects = [];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) rects.push([x * this.tile, y * this.tile, Math.min(this.tile, size - x * this.tile), Math.min(this.tile, size - y * this.tile)]);
    for (const [target, mat, texs] of [[rt, d.mat, rt.textures], [nrt, this.normalMat, [nrt.texture]]]) {
      if (mat === this.normalMat) { this.normalMat.uniforms.tHeight.value = rt.textures[2]; this.normalMat.uniforms.uK.value = d.bump * size / 512; }
      for (let i = 0; i < rects.length; i++) {
        this.#mips(texs, i === 0 || i === rects.length - 1);
        const s0 = performance.now();
        this.#draw(mat, target, rects[i]);
        this.st.genMs += performance.now() - s0; this.st.steps++;
        await tick();
      }
    }
    const old = d.rt ? [d.rt, d.nrt] : null;
    Object.assign(d, { rt, nrt, size });
    for (const m of d.materials) this.#assign(d, m);
    if (old) { old[0].dispose(); old[1].dispose(); }
  }

  /** Bake one material at a given size (two draws). Synchronous on the CPU side; the GPU runs after. */
  bakeOne(name, size) {
    const d = this.defs.get(name), t0 = performance.now();
    const { rt, nrt } = this.#targets(size);
    this.#draw(d.mat, rt);
    this.normalMat.uniforms.tHeight.value = rt.textures[2];
    this.normalMat.uniforms.uK.value = d.bump * size / 512;
    this.#draw(this.normalMat, nrt);
    const old = d.rt ? [d.rt, d.nrt] : null;
    Object.assign(d, { rt, nrt, size });
    for (const m of d.materials) this.#assign(d, m);
    if (old) { old[0].dispose(); old[1].dispose(); }
    this.st.genMs += performance.now() - t0; this.st.steps++;
  }

  fullSize(d) { return d.sizeOverride ?? Math.min(4096, SIZES[this.quality] * (d.hero ? 2 : 1)); }

  /**
   * Bake every material: compile ahead, then the preview size (if smaller than full), then full size; one material per frame.
   * onProgress(done, total). onPreview(): called once every material's preview is done (show the page at that point).
   * Returns stats(). Call again after changing a uniform (uWear, uSeed...) to re-bake.
   */
  async bake({ onProgress = null, onPreview = null, previewFirst = true } = {}) {
    const list = [...this.defs.values()];
    let last = performance.now();
    const tick = async () => { await nextFrame(); const now = performance.now(); this.st.maxFrameMs = Math.max(this.st.maxFrameMs, now - last); last = now; };
    // compile ahead, asynchronously when KHR_parallel_shader_compile is available (r158+: compileAsync) so the main thread is not blocked
    for (const m of [...list.map((d) => d.mat), this.normalMat]) {
      this.quad.material = m;
      if (this.renderer.compileAsync) await this.renderer.compileAsync(this.scene, this.cam); else this.renderer.compile(this.scene, this.cam);
      await tick();
    }
    const passes = previewFirst ? [(d) => Math.min(this.preview, this.fullSize(d)), (d) => this.fullSize(d)] : [(d) => this.fullSize(d)];
    let done = 0; const total = list.length * passes.length;
    for (let pi = 0; pi < passes.length; pi++) {
      for (const d of list) {
        const s = passes[pi](d);
        if (d.size !== s) await this.#bakeTiled(d, s, tick);
        onProgress?.(++done, total);
        await tick();
      }
      if (pi === 0 && passes.length > 1) await onPreview?.();
    }
    return this.stats();
  }

  /** { textureMB, genMs, maxFrameMs, steps, sizes } — for the HUD and NOTES. */
  stats() {
    let mb = 0; const sizes = {};
    for (const d of this.defs.values()) if (d.size) { mb += d.size * d.size * 4 * 4 * (4 / 3) / 1048576; sizes[d.name] = d.size; }
    return { textureMB: +mb.toFixed(1), genMs: +this.st.genMs.toFixed(1), maxFrameMs: +this.st.maxFrameMs.toFixed(1), steps: this.st.steps, sizes };
  }

  /** Set a uniform, then call bake() for the new version (e.g. a wear slider). */
  setUniform(name, key, value) {
    const u = this.defs.get(name).mat.uniforms[key];
    if (u.value?.set && Array.isArray(value)) u.value.set(...value); else u.value = value;
    this.defs.get(name).size = 0;
  }

  dispose() {
    for (const d of this.defs.values()) { d.rt?.dispose(); d.nrt?.dispose(); d.mat.dispose(); }
    this.normalMat.dispose(); this.quad.geometry.dispose();
  }
}

/** Scale a geometry's uv attribute (repeat in metres: su = real width / tile). Call once after creating the geometry. */
export function scaleUV(geometry, su, sv = su) {
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  uv.needsUpdate = true;
  return geometry;
}
