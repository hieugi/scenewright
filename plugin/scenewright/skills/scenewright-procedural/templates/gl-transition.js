// Scene transitions in the GL Transition Specification v1, from the gl-transitions collection, for Three.js
// (read with references/recipes/scene-transition.md). The pure part (parse, wrap, parameter values) runs in Node and
// in the browser; createTransitionPass takes THREE as an argument, so this file imports nothing.
//
// Contract (gl-transitions, https://github.com/gl-transitions/gl-transitions, MIT): a transition is
// `vec4 transition(vec2 uv)`; the host provides `progress` (0 = only the outgoing image, 1 = only the incoming one),
// `ratio` (output width / height), `getFromColor(uv)` and `getToColor(uv)` (uv in [0, 1], origin bottom left), and one
// uniform per parameter, always set: an unset uniform reads 0 and breaks the effect without an error. Output is
// straight (unpremultiplied) RGBA. Load the GLSL ES 3.00 version of one transition from the pinned package with
// `gltUrl(name)`; do not copy the collection. Credit each transition's author and licence (parseTransition reads them).

export const GLT_VERSION = '3.7.0';
/** URL of one transition's GLSL ES 3.00 source in the pinned npm package (names are case-sensitive: `Fade`). */
export const gltUrl = (name, version = GLT_VERSION) => `https://cdn.jsdelivr.net/npm/gl-transitions@${version}/glsl3/${name}.glsl`;

const SIZE = { float: 1, int: 1, bool: 1, vec2: 2, vec3: 3, vec4: 4, ivec2: 2, ivec3: 3, ivec4: 4 };

function parseValue(type, text) {
  const t = text.replace(/\/\/.*$/, '').trim().replace(/;$/, '').trim(); // `0.4 ; // note` form
  if (type === 'bool') { if (/^(true|false)$/.test(t)) return t === 'true'; throw new Error(`bad bool default "${t}"`); }
  const nums = t.replace(/^[a-z]+[234]?\s*\(/, '').replace(/\)$/, '').split(',').map((x) => Number(x.trim()));
  if (nums.some((x) => !Number.isFinite(x))) throw new Error(`bad ${type} default "${t}"`);
  const n = SIZE[type];
  if (n === 1) return type === 'int' ? Math.round(nums[0]) : nums[0];
  if (nums.length === 1) return Array(n).fill(nums[0]); // vec3(0.5) form
  if (nums.length !== n) throw new Error(`${type} default needs ${n} numbers: "${t}"`);
  return nums;
}

/**
 * Read a transition's header and parameters: { name, author, license, description, params: [{ name, type, def, doc }],
 * textures: [names of extra sampler2D uniforms], missing: [params with no `// = default`] }.
 */
export function parseTransition(src) {
  const head = (k) => { const m = src.match(new RegExp(`^//\\s*${k}:\\s*(.+)$`, 'mi')); return m ? m[1].trim() : null; };
  const first = src.match(/^\/\/\s*([A-Za-z0-9_]+)\s+[—-]/m);
  const out = { name: first ? first[1] : null, author: head('Author'), license: head('License'), description: head('Description'), params: [], textures: [], missing: [] };
  let doc = null;
  for (const line of src.split('\n')) {
    const d = line.match(/^\s*\/\/\s*@param\s+(.*)$/); if (d) { doc = d[1].trim(); continue; }
    // `uniform T name; // = default` and the rarer `uniform T name /* = default */;`
    const u = line.match(/^\s*uniform\s+(\w+)\s+(\w+)\s*(?:\/\*\s*=\s*(.+?)\s*\*\/\s*)?;(?:\s*\/\/\s*=\s*(.+))?/);
    if (!u) { if (line.trim()) doc = null; continue; }
    const [, type, name, defBlock, defLine] = u; const def = defBlock ?? defLine;
    if (type === 'sampler2D') { out.textures.push(name); doc = null; continue; }
    if (!SIZE[type]) throw new Error(`unsupported uniform type ${type} ${name}`);
    const p = { name, type, def: def === undefined ? undefined : parseValue(type, def), doc };
    if (p.def === undefined) out.missing.push(name);
    out.params.push(p); doc = null;
  }
  return out;
}

/**
 * Values for every parameter: the defaults, overridden by `overrides`. Throws on an unknown name, a wrong size, or a
 * parameter that has neither (it would read 0).
 */
export function paramValues(parsed, overrides = {}) {
  const known = new Map(parsed.params.map((p) => [p.name, p]));
  for (const k of Object.keys(overrides)) if (!known.has(k)) throw new Error(`unknown parameter "${k}" (has: ${[...known.keys()].join(', ') || 'none'})`);
  const out = {};
  for (const p of parsed.params) {
    const v = overrides[p.name] !== undefined ? overrides[p.name] : p.def;
    if (v === undefined) throw new Error(`parameter "${p.name}" has no default: set it, an unset uniform reads 0`);
    const n = SIZE[p.type];
    if (n > 1 && (!Array.isArray(v) || v.length !== n)) throw new Error(`parameter "${p.name}" (${p.type}) needs ${n} numbers`);
    out[p.name] = Array.isArray(v) ? [...v] : v;
  }
  return out;
}

/** Generic GLSL ES 3.00 fragment shader (#version included) for a raw WebGL2 program; used by the check script. */
export function wrapTransition(src) {
  return `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D from, to;
uniform float progress, ratio;
vec4 getFromColor(vec2 uv) { return texture(from, uv); }
vec4 getToColor(vec2 uv) { return texture(to, uv); }
${src}
void main() { fragColor = transition(vUv); }
`;
}

/**
 * Fragment shader for a THREE.ShaderMaterial (Three.js adds #version 300 es, precision and gl_FragColor). The two
 * includes apply the renderer's tone mapping and output colour space when the pass draws to the canvas, and nothing
 * when it draws to a render target, exactly as for Three's own materials: scenes rendered into linear targets come
 * out as a direct render would. None of the collection's 482 files reuses a name from that prefix (checked for 3.7.0).
 */
export function wrapTransitionThree(src) {
  return `varying vec2 vUv;
uniform sampler2D from, to;
uniform float progress, ratio;
vec4 getFromColor(vec2 uv) { return texture(from, uv); }
vec4 getToColor(vec2 uv) { return texture(to, uv); }
${src}
void main() {
  gl_FragColor = transition(vUv);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
}

export const TRANSITION_VERTEX = `varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/** Ease for progress: transitions are linear in progress; ease the clock, not the shader. */
export const easeInOut = (x) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };

/**
 * A full-frame pass that draws `transition(from, to, progress)` into a render target or the canvas.
 *   const pass = createTransitionPass(THREE, src, { params: { smoothness: 0.3 } });
 *   pass.render(renderer, rtA.texture, rtB.texture, progress, null);  // null = the canvas
 * Render the two scenes into linear targets (HalfFloatType keeps HDR); the pass tone-maps and encodes like a direct
 * render when it draws to the canvas. `toneMapped: false` for inputs that are already display-ready (8-bit sRGB).
 * The output ratio is read from the target (or the renderer's drawing buffer) on every render.
 */
export function createTransitionPass(THREE, src, { params = {}, textures = {}, toneMapped = true } = {}) {
  const parsed = parseTransition(src);
  for (const t of parsed.textures) if (!textures[t]) throw new Error(`transition needs texture "${t}"`);
  const toUniform = (v) => (Array.isArray(v) ? new [null, null, THREE.Vector2, THREE.Vector3, THREE.Vector4][v.length](...v) : v);
  const uniforms = { from: { value: null }, to: { value: null }, progress: { value: 0 }, ratio: { value: 1 } };
  const vals = paramValues(parsed, params);
  for (const [k, v] of Object.entries(vals)) uniforms[k] = { value: toUniform(v) };
  for (const t of parsed.textures) uniforms[t] = { value: textures[t] };
  const material = new THREE.ShaderMaterial({ name: `transition-${parsed.name || 'custom'}`, vertexShader: TRANSITION_VERTEX,
    fragmentShader: wrapTransitionThree(src), uniforms, depthTest: false, depthWrite: false, toneMapped });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new THREE.Mesh(geometry, material); mesh.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(mesh);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const size = new THREE.Vector2();
  return {
    parsed, material,
    setParams(o) { const v = paramValues(parsed, { ...vals, ...o }); Object.assign(vals, v); for (const [k, x] of Object.entries(v)) uniforms[k].value = toUniform(x); },
    render(renderer, fromTex, toTex, progress, target = null) {
      uniforms.from.value = fromTex; uniforms.to.value = toTex; uniforms.progress.value = Math.min(1, Math.max(0, progress));
      if (target) uniforms.ratio.value = target.width / target.height; else { renderer.getDrawingBufferSize(size); uniforms.ratio.value = size.x / size.y; }
      const prev = renderer.getRenderTarget(); renderer.setRenderTarget(target); renderer.render(scene, camera); renderer.setRenderTarget(prev);
    },
    dispose() { material.dispose(); geometry.dispose(); },
  };
}
